/**
 * Network graph: large gene and protein interaction networks.
 *
 * It renders on the GPU through sigma v3 (WebGL) over a graphology graph model,
 * so tens of thousands of nodes and edges stay interactive. When node
 * coordinates are not given, a bounded run of graphology-layout-forceatlas2
 * lays the graph out; otherwise the given x/y are used as they are. Categorical
 * node groups take colors from the shared `plotomics/core` palette. Hovering a
 * node fades the rest of the graph, draws the node, its neighbors and their
 * edges at full colour and shows a tooltip, and zoom and pan are sigma's
 * built-in camera controls. Unless `boundedView` is false, zooming out stops
 * at the view of the whole graph, a pan stops at its edges and zooming in
 * stops at 1/10,000 of its range. A double-click or the reset button in the
 * top right corner goes back to the whole graph (see core/view.ts). When the
 * nodes have groups, a legend of the groups sits where `legendPosition` puts
 * it, beside the graph, so it never covers a node. Hovering an entry fades
 * the other groups in the same way.
 *
 * A numeric `value` per node, such as a log2 fold change, colours the nodes
 * on a colour scale (`colormap`, `vmin`, `vmax`, `vcenter`, as the
 * embedding takes them) with a colour bar in place of the legend of the
 * groups, and a `nodeColor` per node gives each node a colour of its own.
 * A `sizeKey`, such as the R and Python wrappers make for a node size that
 * stands for a value (see `nodeSizeScale`), draws a key of the sizes
 * beside the colour bar or the legend.
 * The labels of the nodes in `selectLabels`, such as the hubs of a gene
 * network, show at any zoom, placed clear of each other and of the other
 * labels. With a `linkGroup` the plot shares its selection and hover with
 * the other plots of that group, matching nodes by `linkKey` (see
 * core/link.ts): a gene picked in a linked volcano stands out here, and a
 * node clicked here is selected there.
 *
 * A hover or an emphasis leaves sigma's graph as it is: its canvases fade by
 * their CSS opacity, and the nodes and edges kept at full colour are drawn
 * on a canvas of their own, between sigma's labels and its hover layers, so
 * a pointer move does not process the whole graph again.
 *
 * The file follows the volcano reference: pure helpers (in `network-core.ts`,
 * unit-tested without a GPU) plus a factory that returns a PlotomicsInstance.
 * Sigma touches WebGL globals at import time, so only this file imports it, and
 * the test path never does.
 *
 * ## Data
 * - `columns.id`      `string[]`         node ids (required; also sets node count)
 * - `columns.x`,`y`   `number[]`         optional precomputed coordinates
 * - `columns.size`    `number[]`         optional per-node size (px radius)
 * - `columns.source`  `string[]`         edge source ids (index-aligned with target)
 * - `columns.target`  `string[]`         edge target ids
 * - `columns.weight`  `number[]`         optional per-edge weight
 * - `columns.color`   `string[]`         optional per-edge color (else defaultEdgeColor)
 * - `columns.value`   `number[]`         optional per-node value -> colour scale
 *                                        and colour bar
 * - `columns.key`     `string[]`         optional per-node link key, named
 *                                        by `linkKey`
 * - `meta.nodeLabels` `string[]`         optional labels (default: id)
 * - `meta.nodeColor`  `string[]`         optional per-node CSS colour; a
 *                                        missing one takes the colour of the
 *                                        value or the group
 * - `meta.nodeGroup`  `string[]`         optional categorical group -> palette color
 * - `meta.nodeGroupLevels` `string[]`    optional order of the groups (an R
 *                                        factor's levels, a pandas
 *                                        Categorical's categories): colours
 *                                        and legend rows follow it, unused
 *                                        levels included; other groups come
 *                                        after, in the order the nodes have them
 * - `meta.edges`      `[src,tgt][]`      alternative edge form (pairs of ids)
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
  serializeSVG,
  padSVG,
  compositePNG,
  releaseContainer,
  categoricalColors,
  MIN_VIEW_SHARE,
  createResetButton,
  type LegendBox,
  type LegendSpec,
  type LegendHandle,
  type LegendPosition,
  FADED_OPACITY,
  HALO_WIDTH,
  createEmphasis,
  drawLegend,
  layoutLegend,
  legendCutsNames,
  type RampName,
  type RampLegendBox,
  ramp,
  colorDomain,
  isDivergingRamp,
  MISSING_GREY,
  formatValue,
  textWidth,
  fitText,
  layoutRampLegend,
  drawRampLegend,
  linearRampTicks,
  type LinkChannel,
  type LinkMessage,
  DEFAULT_LINK_CHANNELS,
  createLinkLayer,
  createLinkPort,
} from "../core/index.js";
import { type TitleOptions, withTitles } from "../core/titles.js";
import { guardDestroy, uniqueId } from "../core/dom.js";
import {
  type LabelBox as PlaceBox,
  placeLabels,
  segmentHitsBox,
} from "../core/place-labels.js";
import {
  bytesToColour,
  colourBytes,
  hideUnreadableColours,
  luminance,
  plainColour,
  setCanvasColour,
  textFallback,
} from "../core/paint.js";
import Graph from "graphology";
import Sigma from "sigma";
import {
  EdgeArrowProgram,
  type NodeLabelDrawingFunction,
} from "sigma/rendering";
import {
  type NetworkLayout,
  type EdgeDrops,
  type GroupLegendEntry,
  type LabelBox,
  type LabelCandidate,
  LABEL_GAP,
  buildGraph,
  clearLabels,
  copyPositions,
  groupColorResolver,
  groupLegend,
  groupOrder,
  layoutChanged,
  type LayoutOptions,
  missingGroup,
  needsLayout,
  nodeValues,
  runForceAtlas2,
  sameLayoutData,
  valueColours,
  type NetworkSizeKey,
  type SizeKeyBox,
  layoutSizeKey,
  sizeKeyEntries,
} from "./network-core.js";

// Re-export the pure helpers so consumers (and lib/index.ts) get the whole
// component surface from this module.
export {
  type EdgeSpec,
  type EdgeDrops,
  type GroupLegendEntry,
  type LabelBox,
  type LabelCandidate,
  type NetworkLayout,
  LABEL_GAP,
  buildGraph,
  clearLabels,
  copyPositions,
  extractEdges,
  groupColorResolver,
  groupLegend,
  groupOrder,
  layoutChanged,
  type LayoutOptions,
  needsLayout,
  nodeValues,
  runForceAtlas2,
  sameLayoutData,
  valueColours,
  type NetworkSizeKey,
  nodeSizeScale,
  sizeBreaks,
} from "./network-core.js";

export interface NetworkOptions extends TitleOptions {
  /** `"forceatlas2"` runs a layout when x/y are missing; `"precomputed"`
   * requires x/y in the data and never runs a layout. */
  layout: NetworkLayout;
  /**
   * Number of ForceAtlas2 iterations, bounded so the layout time stays
   * predictable.
   */
  iterations: number;
  /** Color of a node that has no group. */
  defaultNodeColor: string;
  /** Colour of an edge with no colour of its own. `null` (the default)
   * takes the theme background with a fifth of the theme foreground mixed
   * in, so edges stay quieter than the nodes and the labels on a light and
   * on a dark background. */
  defaultEdgeColor: string | null;
  /** Minimum node size (px) on screen for its label to render. At the
   * default of 4, nodes of the default size are labelled at the starting
   * zoom, and sigma's label grid keeps the labels from crowding. Where
   * the letters of two labels would run into each other, the label of the
   * smaller node is left out. */
  labelThreshold: number;
  /** Node radius (px) when there is no `size` column. */
  defaultNodeSize: number;
  /**
   * Categorical palette to use in place of the `plotomics/core` one. Optional.
   */
  palette: string[] | null;
  /** Draw the graph as directed, with arrowheads. When true, `A -> B` and
   * `B -> A` are kept as distinct edges; when false (default) the graph is
   * undirected and a reciprocal pair collapses to one line. */
  directed: boolean;
  /** Draw a legend of the node groups, where `legendPosition` puts it,
   * when the nodes have groups. */
  showLegend: boolean;
  /**
   * Where the legend of the node groups goes: "right" (the default), in a
   * column right of the graph; "top" or "bottom", in rows above or under
   * it; or "none", which draws no legend, as `showLegend: false` does. A
   * legend at the right takes at most 35% of the width, or 45% when a
   * group name would be cut at 35%, and one above or below at most a fifth
   * of the height. Hovering an entry fades the nodes,
   * edges and labels of the other groups; a click pins the group, and a
   * second click, or a click on empty space, clears it, as new data does.
   */
  legendPosition: LegendPosition;
  theme: Partial<PlotomicsTheme>;
  /** Called with a node id when a node is clicked, or `null` when the empty
   * canvas is clicked. In a Shiny app the runtime injects a handler that pushes
   * the value to `input$<outputId>_selected`. */
  onSelect: ((node: string | null) => void) | null;
  /**
   * Keep pan and zoom inside the graph: zooming out stops at the view that
   * shows all of it, a pan stops at its edges, and zooming in stops at
   * 1/10,000 of its range. `false` lets the view move freely. Either way a
   * double-click, the reset button in the top right corner of the graph,
   * or `resetView()` goes back to the view of the whole graph.
   */
  boundedView: boolean;
  /**
   * The colour scale of the node values, the `value` column: `"viridis"`
   * (the default) or `"ltc"`, or the diverging `"rdbu"` and `"ltcdiv"`,
   * whose neutral middle sits at `vcenter`. Without a `value` column it
   * changes nothing.
   */
  colormap: RampName;
  /**
   * Low end of the colour range of the node values. `null` (the default)
   * takes the smallest value, and with a diverging colormap the range is
   * symmetric about `vcenter`. A value below it takes the colour of the
   * low end.
   */
  vmin: number | null;
  /** High end of the colour range of the node values, read as `vmin` is. */
  vmax: number | null;
  /**
   * The value a diverging colormap ("rdbu", "ltcdiv") puts at its neutral
   * middle: the automatic range is symmetric about it, and a `vmin` or
   * `vmax` given alone is mirrored about it. `null` (the default) is 0. It
   * changes nothing with a sequential colormap, or when both `vmin` and
   * `vmax` are given.
   */
  vcenter: number | null;
  /**
   * Title of the legend: of the colour bar of the node values, `"value"`
   * when `null` (the default), or of the legend of the node groups, none
   * when `null`. The tooltip names the value of a node by it too.
   */
  legendTitle: string | null;
  /**
   * Ids of the nodes whose labels always show, such as the hubs of a gene
   * network: at any zoom and whatever `labelThreshold`, while the node is
   * on screen. Their labels are placed first, each next to its node or a
   * little away from it with a leader line, clear of each other and of the
   * nodes they label, and the other labels keep clear of them. Meant for a
   * few dozen nodes.
   */
  selectLabels: string[] | null;
  /**
   * A key of the node sizes, for a node size that stands for a value, such
   * as the number of partners of a gene: `{ title, values, radii }`, each
   * value with the radius in px a node of that value has at the view of
   * the whole graph (nodes grow as the view zooms in). The key goes where
   * `legendPosition` puts the legend: under the colour bar or the legend
   * at the right, or beside it above or under the graph, on a line of its
   * own when there is no room beside it. `nodeSizeScale` makes the radii
   * of the `size` column and the key from a value per node, as the R and
   * Python wrappers do for `size_by`. `null` (the default) draws none.
   */
  sizeKey: NetworkSizeKey | null;
  /**
   * The link group of the plot. Plots in one group share a selection and a
   * hover: genes selected in a linked volcano keep their colour here and
   * the rest of the graph fades, the gene hovered there is circled here,
   * and a node clicked here is selected there (see `linkPlots`). A click
   * on the empty canvas clears the selection. `null` (the default) links
   * the plot to none.
   */
  linkGroup: string | null;
  /**
   * The data column that holds the key of each node, which the plots of a
   * link group match marks by. `null` (the default) takes the node id.
   */
  linkKey: string | null;
  /**
   * What the plot shares with its link group: `"select"` and `"hover"`,
   * both by default.
   */
  linkChannels: LinkChannel[];
  /**
   * Called with each link message the plot sends to its group: the
   * selections and hovers its user makes. The Python binding passes them
   * on through the kernel. JavaScript only.
   */
  onLink: ((message: LinkMessage) => void) | null;
}

/** The handle {@link createNetwork} returns. */
export interface NetworkInstance extends PlotomicsInstance<NetworkOptions> {
  /**
   * Go back to the home view, the one that shows the whole graph, as a
   * double-click or the reset button does: the camera moves there over
   * 150 ms. Does nothing at the home view, and nothing after `destroy()`.
   */
  resetView(): void;
}

export const defaultNetworkOptions: NetworkOptions = {
  layout: "forceatlas2",
  iterations: 200,
  defaultNodeColor: "#7c8598",
  defaultEdgeColor: null,
  labelThreshold: 4,
  defaultNodeSize: 4,
  palette: null,
  directed: false,
  showLegend: true,
  legendPosition: "right",
  theme: {},
  onSelect: null,
  boundedView: true,
  colormap: "viridis",
  vmin: null,
  vmax: null,
  vcenter: null,
  legendTitle: null,
  selectLabels: null,
  sizeKey: null,
  linkGroup: null,
  linkKey: null,
  linkChannels: [...DEFAULT_LINK_CHANNELS],
  onLink: null,
};

const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";
/** Sigma's camera at the view of the whole graph, where it starts. */
const HOME = { x: 0.5, y: 0.5, angle: 0, ratio: 1 };
/** How long the camera takes to go back to the home view, in ms. */
const RESET_MS = 150;

/**
 * Whether a camera state is the home view, give or take rounding. Sigma
 * bounds a pan through its float32 matrices, which leaves the camera up to
 * about 1e-7 off home after a drag at home: a millionth of the graph, far
 * below a pixel.
 */
function atHome(state: typeof HOME): boolean {
  return (
    Math.abs(state.x - HOME.x) < 1e-6 &&
    Math.abs(state.y - HOME.y) < 1e-6 &&
    Math.abs(state.ratio - HOME.ratio) < 1e-6 &&
    Math.abs(state.angle - HOME.angle) < 1e-6
  );
}
/** Cap on legend rows before the rest go into a "+N more" line. */
const LEGEND_MAX = 14;
/** The largest share of the widget's width that a legend at the right takes. */
const MAX_LEGEND_SHARE = 0.35;
/**
 * The largest share of the width a legend at the right takes when a group
 * name would be cut at MAX_LEGEND_SHARE.
 */
const WIDE_LEGEND_SHARE = 0.45;
/** Space left and right of a legend at the right, in px. */
const LEGEND_PAD = 8;
/** Space between the graph and a legend above or below it, in px. */
const LEGEND_GAP = 8;
/** The largest share of the height that a legend above or below takes. */
const LEGEND_ROW_SHARE = 0.2;
/** Gap between the colour bar or the legend and the size key, in px. */
const KEY_GAP = 14;
/** Gap between the legend and the size key beside it on a line, in px. */
const BAND_KEY_GAP = 20;
/** Gap between the legend and the size key on a line under it, in px. */
const BAND_ROW_GAP = 6;
/** The legend key of the nodes with no group. */
const MISSING_KEY = "";
/** Share of the theme foreground in the default edge colour. */
const EDGE_MIX = 0.2;
/**
 * Hex colours sigma reads as they are: 3, 6 or 8 digits. It reads the 4
 * digits of "#rgba" as the first digits of "#rrggbb", so those are read
 * for it like any other colour.
 */
const SIGMA_HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
/** Room sigma keeps by default between the node centres and its edges. */
const STAGE_PADDING = 30;
/** Sigma's canvases, bottom first, with the focus canvas of a hover or an
 * emphasis over the labels. A hovered node is redrawn on hoverNodes above
 * the label box that hovers paints. */
const LAYER_ORDER = [
  "edges",
  "edgeLabels",
  "nodes",
  "labels",
  "focus",
  "hovers",
  "hoverNodes",
];
/** Sigma's canvases a hover or an emphasis fades. */
const FADED_LAYERS = new Set(["edges", "edgeLabels", "nodes", "labels"]);
/**
 * Rings of places a label that always shows tries around its node, each
 * a text line further out, while there are at most FORCED_MANY of them;
 * past that FEW_RINGS, which keeps a frame short.
 */
const FORCED_RINGS = 16;
const FEW_RINGS = 4;
const FORCED_MANY = 60;
/** The legend title of the colour bar when `legendTitle` is null. */
const VALUE_TITLE = "value";
/** The legend label of the swatch for nodes with no value. */
const MISSING_LABEL = "NA";

/**
 * The colours sigma draws a hover with, as hex or rgba(), the only forms
 * sigma reads: any other colour, such as "none", "grey90" or var(), it
 * draws black.
 *
 * - `label`: the label text, in the theme foreground, or, when that
 *   cannot be read, the default foreground for the background.
 * - `box`: the box behind a hovered label. It is the theme background when
 *   the label reads on it (a contrast of 4.5 or more), else white behind a
 *   dark label and near black behind a light one.
 * - `dim`: a quiet colour for faded nodes. It is the grid colour, or, for
 *   a grid colour that paints nothing, the background with 15% of the
 *   label colour mixed in, or the label colour at 20% over no background.
 *   The plot itself fades by opacity; `dim` is for a page that draws a
 *   fade of its own.
 */
export function hoverColours(
  theme: Pick<PlotomicsTheme, "foreground" | "background" | "grid">,
  el?: Element,
): { label: string; box: string; dim: string } {
  const fg = colourBytes(theme.foreground, el) ??
    colourBytes(textFallback("foreground", theme.background, el)) ?? [
      0, 0, 0, 255,
    ];
  const bg = colourBytes(theme.background, el);
  const opaque = bg && bg[3] === 255 ? bg : null;
  const lf = luminance(fg);
  const lb = opaque ? luminance(opaque) : 0;
  const contrast = (Math.max(lf, lb) + 0.05) / (Math.min(lf, lb) + 0.05);
  // White and black read equally well on a luminance of about 0.18.
  const box =
    opaque && contrast >= 4.5
      ? bytesToColour(opaque)
      : lf < 0.18
        ? "#ffffff"
        : "#111827";
  let dim = plainColour(theme.grid, el);
  if (!dim) {
    dim = opaque
      ? bytesToColour(
          [0, 1, 2].map((i) =>
            Math.round(0.85 * (opaque[i] as number) + 0.15 * (fg[i] as number)),
          ),
        )
      : `rgba(${fg[0]}, ${fg[1]}, ${fg[2]}, 0.2)`;
  }
  return { label: bytesToColour(fg), box, dim };
}

/**
 * The colour of an edge with no colour of its own, as hex or rgba(), the
 * forms sigma reads. A `given` colour is used as it is, with var() and
 * currentColor read inside `el`; one that paints nothing, or that cannot
 * be read, is clear, as sigma draws any other form black. Without one it
 * is the theme background with a fifth of the foreground mixed in, which
 * stays quieter than the nodes and the labels on a light and on a dark
 * background. A foreground that cannot be read is the default one for the
 * background, as the labels take it. Over a background that paints
 * nothing it is the foreground at a fifth.
 */
export function edgeColour(
  theme: Pick<PlotomicsTheme, "foreground" | "background">,
  given: string | null,
  el?: Element,
): string {
  if (given) return plainColour(given, el) ?? "rgba(0, 0, 0, 0)";
  const fg = colourBytes(theme.foreground, el) ??
    colourBytes(textFallback("foreground", theme.background, el)) ?? [
      0, 0, 0, 255,
    ];
  const bg = colourBytes(theme.background, el);
  if (bg && bg[3] === 255) {
    return bytesToColour(
      [0, 1, 2].map((i) =>
        Math.round(
          (1 - EDGE_MIX) * (bg[i] as number) + EDGE_MIX * (fg[i] as number),
        ),
      ),
    );
  }
  return `rgba(${fg[0]}, ${fg[1]}, ${fg[2]}, ${EDGE_MIX})`;
}

type LabelArgs = Parameters<NodeLabelDrawingFunction>;

/**
 * Which side of its node a label goes on, and its width. Sigma puts it on
 * the right; a label that would run past the right edge goes on the left.
 * A label that `wasLeft` in the frame before stays there while it fits
 * there, so a zoom that moves its node away from the edge does not make it
 * jump to the other side and back. Sets the label font on the context.
 */
function labelSide(
  context: LabelArgs[0],
  data: LabelArgs[1],
  settings: LabelArgs[2],
  wasLeft = false,
): { left: boolean; width: number; metrics: TextMetrics } {
  context.font = `${settings.labelWeight} ${settings.labelSize}px ${settings.labelFont}`;
  const metrics = context.measureText(data.label ?? "");
  const width = metrics.width;
  // The context is scaled by the pixel ratio; the edge is in CSS pixels.
  const edge = context.canvas.width / (context.getTransform().a || 1);
  const past = data.x + data.size + 3 + width > edge;
  const fitsLeft = data.x - data.size - 3 - width >= 0;
  return { left: past || (wasLeft && fitsLeft), width, metrics };
}

/**
 * Where a node label goes, on the side that {@link labelSide} picks: the x
 * its text starts at, its baseline, and the box its letters fill.
 */
function labelPlace(
  context: LabelArgs[0],
  data: LabelArgs[1],
  settings: LabelArgs[2],
  wasLeft = false,
): { x: number; baseline: number; box: LabelBox; left: boolean } {
  const size = settings.labelSize;
  const { left, width, metrics } = labelSide(context, data, settings, wasLeft);
  const x = left
    ? Math.max(0, data.x - data.size - 3 - width)
    : data.x + data.size + 3;
  const baseline = data.y + size / 3;
  // A browser without the measures of the letters gets the advance width
  // and most of the font size.
  const ink = (v: number, fallback: number) =>
    Number.isFinite(v) ? v : fallback;
  return {
    x,
    baseline,
    left,
    box: {
      left: x - ink(metrics.actualBoundingBoxLeft, 0),
      right: x + ink(metrics.actualBoundingBoxRight, width),
      top: baseline - ink(metrics.actualBoundingBoxAscent, size * 0.8),
      bottom: baseline + ink(metrics.actualBoundingBoxDescent, size * 0.2),
    },
  };
}

/** A node label, on the side that {@link labelSide} picks. */
function drawNodeLabel(
  context: LabelArgs[0],
  data: LabelArgs[1],
  settings: LabelArgs[2],
  wasLeft = false,
): void {
  if (!data.label) return;
  const { x, baseline } = labelPlace(context, data, settings, wasLeft);
  context.fillStyle = settings.labelColor.color ?? "#000";
  context.fillText(data.label, x, baseline);
}

/** A node label sigma asks for in a frame: where it goes, and how. */
interface FrameLabel extends LabelCandidate {
  /** The node. */
  key: string;
  /** Whether the label went on the left of its node. */
  left: boolean;
  text: string;
  x: number;
  baseline: number;
  font: string;
  color: string;
  /** Whether the label always shows (see `selectLabels`). */
  forced: boolean;
  /** The node on screen: its centre and radius, in CSS px. */
  nodeX: number;
  nodeY: number;
  nodeSize: number;
  /** The advance width of the text, in px, and its font size. */
  width: number;
  fontSize: number;
}

/** A line from a node to its label set away from it, in CSS px. */
interface Leader {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Where a label that always shows went in a frame. */
interface ForcedSpot {
  text: string;
  x: number;
  baseline: number;
  align: CanvasTextAlign;
  /** The box of the line of text, as the placer took it. */
  box: LabelBox;
  leader: Leader | null;
  font: string;
  color: string;
}

/** The height of a line of `font` above and below its baseline, in px. */
function lineBox(
  context: CanvasRenderingContext2D,
  font: string,
  size: number,
): { ascent: number; descent: number } {
  context.font = font;
  const m = context.measureText("Mg");
  return m.fontBoundingBoxAscent > 0 && m.fontBoundingBoxDescent >= 0
    ? { ascent: m.fontBoundingBoxAscent, descent: m.fontBoundingBoxDescent }
    : { ascent: size * 0.92, descent: size * 0.24 };
}

/**
 * Place the labels that always show on a canvas `width` x `height` CSS px:
 * larger nodes first, each next to its node or on a ring further out with
 * a leader line, clear of the labels placed before it and of the nodes
 * they label (see placeLabels). A label whose node is off the canvas gets
 * no place.
 */
function placeForced(
  context: CanvasRenderingContext2D,
  labels: readonly FrameLabel[],
  width: number,
  height: number,
): (ForcedSpot | null)[] {
  if (!labels.length) return [];
  const order = labels
    .map((_, i) => i)
    .filter((i) => {
      const l = labels[i] as FrameLabel;
      return (
        l.nodeX >= 0 && l.nodeX <= width && l.nodeY >= 0 && l.nodeY <= height
      );
    })
    .sort(
      (a, b) =>
        (labels[b] as FrameLabel).nodeSize -
          (labels[a] as FrameLabel).nodeSize || a - b,
    );
  const out: (ForcedSpot | null)[] = labels.map(() => null);
  if (!order.length) return out;
  const first = labels[order[0] as number] as FrameLabel;
  const { ascent, descent } = lineBox(context, first.font, first.fontSize);
  const items = order.map((i) => {
    const l = labels[i] as FrameLabel;
    return {
      x: l.nodeX,
      y: l.nodeY,
      r: l.nodeSize,
      width: l.width,
      force: true,
    };
  });
  const spots = placeLabels(
    items,
    { left: 0, top: 0, right: width, bottom: height },
    first.fontSize,
    [],
    {
      rings: order.length > FORCED_MANY ? FEW_RINGS : FORCED_RINGS,
      ascent,
      descent,
    },
  );
  order.forEach((i, k) => {
    const s = spots[k];
    const l = labels[i] as FrameLabel;
    if (!s) return;
    out[i] = {
      text: l.text,
      x: s.x,
      baseline: s.y,
      align: s.anchor === "middle" ? "center" : s.anchor,
      box: s.box as PlaceBox,
      leader: s.leader,
      font: l.font,
      color: l.color,
    };
  });
  return out;
}

/**
 * Draw the labels that always show, and their leader lines first, each
 * label over a halo of `halo`. The text align of the context is put back.
 */
function drawForced(
  context: CanvasRenderingContext2D,
  spots: Iterable<ForcedSpot>,
  halo: string | null,
  leaderColour: string,
): void {
  const list = [...spots];
  const align = context.textAlign;
  context.strokeStyle = leaderColour;
  context.lineWidth = 1;
  for (const s of list) {
    if (!s.leader) continue;
    context.beginPath();
    context.moveTo(s.leader.x1, s.leader.y1);
    context.lineTo(s.leader.x2, s.leader.y2);
    context.stroke();
  }
  for (const s of list) {
    context.font = s.font;
    context.textAlign = s.align;
    drawHaloText(context, s.text, s.x, s.baseline, halo);
    context.fillStyle = s.color;
    context.fillText(s.text, s.x, s.baseline);
  }
  context.textAlign = align;
}

/**
 * Sigma's label grid, which its types leave out: per cell, the nodes in
 * the order the grid ranks them.
 */
interface LabelGrid {
  cells?: unknown;
}

/**
 * The node labels of a frame. Sigma asks for each label in turn, cell by
 * cell of its label grid; they are collected here and drawn when the frame
 * is done, larger nodes first and with no label whose letters run into one
 * already drawn (see {@link clearLabels}). Sigma's grid shows a set number
 * of labels per cell, but labels in neighbouring cells can still overlap.
 * The labels drawn in the frame before go first, so a zoom does not make a
 * label blink out for a frame.
 */
class FrameLabels {
  private labels: FrameLabel[] = [];
  private context: CanvasRenderingContext2D | null = null;
  /** The nodes whose labels the frame before drew. */
  private shown = new Set<string>();
  /** The nodes whose labels went on the left in the frame before. */
  private left = new Set<string>();
  /** The place of each node in its cell of sigma's label grid. */
  private ranks = new Map<string, number>();
  /** The cells the ranks were read from. */
  private rankedCells: unknown = null;
  /** Where the labels that always show went in the frame before. */
  private spots = new Map<string, ForcedSpot>();

  /**
   * Read the place of each node in its cell of sigma's label grid, once
   * each time sigma builds the grid again. A sigma without the grid where
   * this looks leaves the ranks out, and labels on screen then go by the
   * size of their node.
   */
  private readRanks(renderer: Sigma): void {
    // The grid is sigma's own, outside its types, so a cell that is not a
    // list of nodes is passed over, and a read that throws leaves the
    // ranks out; the labels on screen then go by the size of their node.
    try {
      const grid = (renderer as unknown as { labelGrid?: LabelGrid }).labelGrid;
      const cells = grid?.cells;
      if (cells === this.rankedCells) return;
      this.rankedCells = cells;
      this.ranks = new Map();
      if (!cells || typeof cells !== "object") return;
      for (const cell of Object.values(cells)) {
        if (!Array.isArray(cell)) continue;
        cell.forEach((c: unknown, i) => {
          const key = (c as { key?: unknown } | null)?.key;
          if (typeof key === "string") this.ranks.set(key, i);
        });
      }
    } catch {
      this.rankedCells = null;
      this.ranks = new Map();
    }
  }

  /** The drawing function sigma calls for each label. */
  readonly collect: NodeLabelDrawingFunction = (context, data, settings) => {
    if (!data.label) return;
    // Sigma passes the node as `key`, which its type leaves out.
    const key = (data as { key?: string }).key ?? data.label;
    const { x, baseline, box, left } = labelPlace(
      context,
      data,
      settings,
      this.left.has(key),
    );
    this.context = context;
    const width = context.measureText(data.label).width;
    this.labels.push({
      key,
      left,
      shown: this.shown.has(key),
      text: data.label,
      x,
      baseline,
      box,
      size: data.size,
      font: context.font,
      color: settings.labelColor.color ?? "#000",
      forced: !!(data as { forceLabel?: boolean }).forceLabel,
      nodeX: data.x,
      nodeY: data.y,
      nodeSize: data.size,
      width,
      fontSize: settings.labelSize,
    });
  };

  /** Forget the labels collected so far, as a new frame starts. */
  clear(): void {
    this.labels = [];
  }

  /** Whether the label of `key` went on the left in the frame before. */
  wasLeft(key: string): boolean {
    return this.left.has(key);
  }

  /** Whether the frame before drew the label of `key`. */
  wasShown(key: string): boolean {
    return this.shown.has(key);
  }

  /**
   * Where the label of `key`, one that always shows, went in the frame
   * before; undefined for any other.
   */
  spot(key: string): ForcedSpot | undefined {
    return this.spots.get(key);
  }

  /**
   * Draw the labels: first those that always show (see placeForced), then
   * the others that keep clear of them, of their leader lines and of each
   * other, each over a halo of `halo`, the background (none for null), and
   * forget them all. Leader lines are drawn in `leader`. With `remember`,
   * the next frame lets them go first.
   */
  draw(
    remember: boolean,
    renderer: Sigma | null,
    halo: string | null,
    leader = "#888888",
  ): void {
    const context = this.context;
    const drawn = new Set<string>();
    const spots = new Map<string, ForcedSpot>();
    // Sigma builds its grid again in the frame, before it asks for labels.
    if (renderer) this.readRanks(renderer);
    for (const label of this.labels) label.rank = this.ranks.get(label.key);
    if (context) {
      const t = context.getTransform();
      const w = context.canvas.width / (t.a || 1);
      const h = context.canvas.height / (t.d || 1);
      const forced = this.labels.filter((l) => l.forced);
      const rest = this.labels.filter((l) => !l.forced);
      placeForced(context, forced, w, h).forEach((s, k) => {
        if (s) spots.set((forced[k] as FrameLabel).key, s);
      });
      const boxes = [...spots.values()].map((s) => s.box);
      const leaders = [...spots.values()]
        .map((s) => s.leader)
        .filter((l): l is Leader => l !== null);
      const keep = clearLabels(rest, LABEL_GAP, boxes).filter(
        (i) =>
          !leaders.some((l) =>
            segmentHitsBox(l, (rest[i] as FrameLabel).box, LABEL_GAP),
          ),
      );
      for (const i of keep) {
        const label = rest[i] as FrameLabel;
        context.font = label.font;
        drawHaloText(context, label.text, label.x, label.baseline, halo);
        context.fillStyle = label.color;
        context.fillText(label.text, label.x, label.baseline);
        drawn.add(label.key);
      }
      drawForced(context, spots.values(), halo, leader);
      for (const key of spots.keys()) drawn.add(key);
    }
    if (remember) {
      this.shown = drawn;
      this.spots = spots;
      this.left = new Set(
        this.labels.filter((label) => label.left).map((label) => label.key),
      );
    }
    this.labels = [];
  }
}

/**
 * The halo of a label on a canvas: a stroke in `halo`, the background, as
 * wide as the SVG halos of the other plots, under the letters the caller
 * fills next. Nothing for a null halo.
 */
function drawHaloText(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  halo: string | null,
): void {
  if (!halo) return;
  context.strokeStyle = halo;
  context.lineWidth = HALO_WIDTH;
  context.lineJoin = "round";
  context.miterLimit = 2;
  context.strokeText(text, x, y);
}

/**
 * The hovered node: sigma's box with a shadow around the node and its
 * label, in `fill`, on the same side as the label, then the label itself.
 */
function drawNodeHover(
  context: LabelArgs[0],
  data: LabelArgs[1],
  settings: LabelArgs[2],
  fill: string,
  wasLeft = false,
): void {
  const size = settings.labelSize;
  const pad = 2;
  context.fillStyle = fill;
  context.shadowOffsetX = 0;
  context.shadowOffsetY = 0;
  context.shadowBlur = 8;
  context.shadowColor = "#000";
  if (typeof data.label === "string") {
    const { left, width } = labelSide(context, data, settings, wasLeft);
    const boxWidth = Math.round(width + 5);
    const boxHeight = Math.round(size + 2 * pad);
    const radius = Math.max(data.size, size / 2) + pad;
    const angle = Math.asin(boxHeight / 2 / radius);
    const dx = Math.sqrt(Math.abs(radius ** 2 - (boxHeight / 2) ** 2));
    // The box runs right of the node, or left of it for a label on the left.
    const s = left ? -1 : 1;
    context.beginPath();
    context.moveTo(data.x + s * dx, data.y + boxHeight / 2);
    context.lineTo(data.x + s * (radius + boxWidth), data.y + boxHeight / 2);
    context.lineTo(data.x + s * (radius + boxWidth), data.y - boxHeight / 2);
    context.lineTo(data.x + s * dx, data.y - boxHeight / 2);
    if (left)
      context.arc(data.x, data.y, radius, Math.PI + angle, Math.PI - angle);
    else context.arc(data.x, data.y, radius, angle, -angle);
    context.closePath();
    context.fill();
  } else {
    context.beginPath();
    context.arc(data.x, data.y, data.size + pad, 0, Math.PI * 2);
    context.closePath();
    context.fill();
  }
  context.shadowOffsetX = 0;
  context.shadowOffsetY = 0;
  context.shadowBlur = 0;
  drawNodeLabel(context, data, settings, wasLeft);
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

const createUntitled: PlotomicsFactory<NetworkOptions, NetworkInstance> = (
  el,
  initial,
) => {
  let opts: NetworkOptions = mergeOptions(
    defaultNetworkOptions,
    initial.options,
  );
  let theme = resolveTheme(opts.theme);
  let data: PlotomicsData = initial.data ?? { columns: {} };

  el.style.position = el.style.position || "relative";
  // The plot's frame paints the theme background over the whole element,
  // under sigma's transparent canvases, so the element's own background is
  // left as it is.
  const host = document.createElement("div");
  host.style.cssText = "position:absolute;left:0;top:0;overflow:hidden;";
  // The legend, beside the graph.
  const svg = document.createElementNS(SVG_NS, "svg") as SVGSVGElement;
  svg.style.cssText =
    "position:absolute;inset:0;pointer-events:none;overflow:visible;";
  // Sigma and the legend draw in the plot box: the element less the theme
  // padding. `width` and `height` below are the size of the box.
  const plot = createPlotBox(el);
  plot.box.append(host, svg);
  let outerW = 0;
  let outerH = 0;
  /** Fit the plot box to an element `w` x `h` px and take its size. */
  function fitBox(w = outerW, h = outerH) {
    outerW = w;
    outerH = h;
    ({ width, height } = plot.fit(w, h, theme));
  }
  const tooltip: Tooltip = createTooltip(el, theme);
  // Over the graph, in its top right corner, clear of the legend.
  // A wheel over it zooms the graph, through sigma's mouse layer.
  const resetButton = createResetButton(
    plot.box,
    el,
    () => resetView(),
    () => host.querySelector("canvas.sigma-mouse"),
  );

  let width = 0;
  let height = 0;
  /** The graph's part of the plot box: all of it less the legend's room. */
  let area = { top: 0, width: 0, height: 0 };
  let legend: GroupLegendEntry[] = [];
  /** The legend laid out for the plot box of now; null for none. */
  let legendBox: LegendBox | null = null;
  /** The legend drawn last; null for none. */
  let legendShown: LegendHandle | null = null;
  /**
   * The group emphasized from the legend: its nodes and the edges between
   * them keep their colour, and the rest of the graph fades.
   */
  const emphasis = createEmphasis((active) => {
    legendShown?.setActive(active);
    drawFocus();
  });
  /** The colour bar of the node values, laid out for now; null for none. */
  let rampBox: RampLegendBox | null = null;
  /** The size key, laid out, and its top left corner; null for none. */
  let sizeBox: SizeKeyBox | null = null;
  let sizeAt: [number, number] = [0, 0];
  /** The top left corner of the colour bar or the legend. */
  let legendAt: [number, number] = [0, 0];
  /** The id of the gradient of the colour bar, unique on the page. */
  const rampId = uniqueId("plotomics-network-ramp");
  /** The outline of the node the link group hovers, over the graph. */
  const linkLayer = createLinkLayer(plot.box);
  /** The keys the link group selected, or null for none. */
  let groupKeys: string[] | null = null;
  /** The nodes selected, from the link group or by a click; null for none. */
  let linkSelected: string[] | null = null;
  /** The key the link group hovers, or null. */
  let hoverKey: string | null = null;
  /** The key of the node hovered here, as last sent to the group. */
  let sentHover: string | null = null;
  /** The colour of the leader lines of the labels that always show. */
  let leader = "#888888";

  let graph: Graph = new Graph();
  let renderer: Sigma | null = null;
  /**
   * The camera bounds the renderer was last given (see applyBounds), as
   * text; empty for a renderer that has none yet.
   */
  let boundsSet = "";
  /** The node labels of the frame being drawn. */
  const frameLabels = new FrameLabels();
  /**
   * The hover colours the renderer draws with (see hoverColours) and the
   * colour of the edges of a hovered node. The renderer reads them when it
   * draws, so a recolour changes them in place.
   */
  let hover = { label: "#000000", box: "#ffffff", dim: "#e5e7eb" };
  let hoverEdge = "#000000";
  let hovered: string | null = null;
  let neighborSet: Set<string> = new Set();
  /** The colour of the label halos: the background as a canvas reads it. */
  let halo: string | null = null;
  /**
   * The canvas a hover or an emphasis draws the nodes and edges it keeps
   * on, over sigma's labels and under its hover layers.
   */
  const focus = document.createElement("canvas");
  focus.className = "plotomics-focus";
  focus.style.cssText = "position:absolute;left:0;top:0;pointer-events:none;";
  /** Whether sigma's canvases are faded now. */
  let faded = false;
  /** The nodes of the group emphasized, and the edges between them. */
  let members: {
    graph: Graph;
    key: string;
    nodes: string[];
    edges: string[];
  } | null = null;
  /** The nodes selected, and the edges between them. */
  let chosen: {
    graph: Graph;
    ids: string[];
    nodes: string[];
    edges: string[];
  } | null = null;

  /** A number option as a finite number, or null. */
  const finite = (v: unknown): number | null =>
    typeof v === "number" && Number.isFinite(v) ? v : null;

  /** The node values of the data, read once for each data. */
  let valueCache: {
    data: PlotomicsData;
    values: Float64Array | null;
  } | null = null;
  function values(): Float64Array | null {
    if (!valueCache || valueCache.data !== data) {
      valueCache = { data, values: nodeValues(data) };
    }
    return valueCache.values;
  }

  /** The colour range of the node values, or null without a value column. */
  function valueDomain(): [number, number] | null {
    const v = values();
    if (!v) return null;
    return colorDomain(v, {
      vmin: finite(opts.vmin),
      vmax: finite(opts.vmax),
      diverging: isDivergingRamp(opts.colormap),
      center: finite(opts.vcenter),
    });
  }

  /** The colours of the nodes given in the `nodeColor` column, or null. */
  function ownColours(): unknown[] | null {
    const given = data.meta?.nodeColor;
    return Array.isArray(given) ? given : null;
  }

  /**
   * The colour of the node in a row of the data when it does not take the
   * colour of its group: its own colour, else the colour of its value.
   * Undefined when the data has neither column.
   */
  function nodeColourAt(): ((row: number) => string | undefined) | undefined {
    const own = ownColours();
    const v = values();
    const domain = valueDomain();
    const byValue =
      v && domain
        ? valueColours(v, domain, ramp(opts.colormap), MISSING_GREY)
        : null;
    if (!own && !byValue) return undefined;
    const read = edgeColourReader();
    return (row) => {
      const c = own?.[row];
      if (own && !missingGroup(c)) return read(String(c));
      return byValue?.[row];
    };
  }

  /** Whether a node takes the colour of a missing value. */
  function missingValues(): boolean {
    const v = values();
    if (!v) return false;
    const own = ownColours();
    for (let i = 0; i < v.length; i += 1) {
      if (!Number.isFinite(v[i] as number) && (!own || missingGroup(own[i]))) {
        return true;
      }
    }
    return false;
  }

  /**
   * What the legend shows: a colour bar of the node values, the node
   * groups, or nothing when each node has a colour of its own.
   */
  function legendKind(): "ramp" | "groups" | "none" {
    if (values()) return "ramp";
    return ownColours() ? "none" : "groups";
  }

  /** The ids of the nodes whose labels always show. */
  function forcedIds(): Set<string> {
    return new Set((opts.selectLabels ?? []).map(String));
  }

  /** The legend entries of the node groups, when the groups colour the nodes. */
  function groupEntries(
    colorFor: (group: string) => string,
  ): GroupLegendEntry[] {
    if (legendKind() !== "groups") return [];
    return groupLegend(
      graph,
      sigmaColour(opts.defaultNodeColor),
      groupLevels(),
      colorFor,
    );
  }

  // --- linked plots ---------------------------------------------------------

  /** The nodes of each link key, and the key of each node, for the data. */
  let keyCache: {
    data: PlotomicsData;
    linkKey: string | null;
    nodes: Map<string, string[]>;
    keyOf: Map<string, string>;
  } | null = null;
  function linkKeysNow() {
    if (
      keyCache &&
      keyCache.data === data &&
      keyCache.linkKey === opts.linkKey
    ) {
      return keyCache;
    }
    const ids = (data.columns.id as ArrayLike<unknown> | undefined) ?? [];
    let col: ArrayLike<unknown> = ids;
    if (typeof opts.linkKey === "string" && opts.linkKey) {
      const given = data.columns[opts.linkKey] as
        | ArrayLike<unknown>
        | undefined;
      if (given) col = given;
      else {
        console.warn(
          `plotomics network: linkKey names the column "${opts.linkKey}", which the data does not have; the plot links its nodes by id.`,
        );
      }
    }
    const nodes = new Map<string, string[]>();
    const keyOf = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 1) {
      const id = String(ids[i]);
      if (keyOf.has(id)) continue;
      const k = col[i];
      if (missingGroup(k)) continue;
      const key = String(k);
      keyOf.set(id, key);
      const list = nodes.get(key);
      if (list) list.push(id);
      else nodes.set(key, [id]);
    }
    keyCache = { data, linkKey: opts.linkKey, nodes, keyOf };
    return keyCache;
  }

  /** The nodes of the graph with one of `keys`. */
  function nodesOfKeys(keys: readonly string[]): string[] {
    const { nodes } = linkKeysNow();
    const out: string[] = [];
    for (const k of keys) {
      for (const node of nodes.get(k) ?? []) {
        if (graph.hasNode(node)) out.push(node);
      }
    }
    return out;
  }

  const link = createLinkPort({
    receive(message) {
      if (message.channel === "select") {
        groupKeys = message.keys.length ? message.keys : null;
        linkSelected = groupKeys ? nodesOfKeys(groupKeys) : null;
        chosen = null;
        drawFocus();
      } else if (message.channel === "hover") {
        hoverKey = message.key;
        drawLinkHover();
      }
    },
    sent: (message) => opts.onLink?.(message),
  });

  /** Send the node hovered here to the link group, by its key. */
  function shareHover(node: string | null) {
    if (!link.has("hover")) return;
    const key = node === null ? null : (linkKeysNow().keyOf.get(node) ?? null);
    if (key === sentHover) return;
    sentHover = key;
    link.send({ channel: "hover", key });
  }

  /**
   * Select the node clicked, or none for a click on the empty canvas, and
   * send the selection to the link group, when the plot shares one. A node
   * with no link key stays selected here, as a point with no key does in
   * the volcano: the group hears no key from it, so it sends nothing, or an
   * empty selection when that replaces a selection the group holds.
   */
  function shareSelect(node: string | null) {
    if (!link.has("select")) return;
    const key = node === null ? null : (linkKeysNow().keyOf.get(node) ?? null);
    if (node === null && linkSelected === null && groupKeys === null) return;
    linkSelected = node === null ? null : [node];
    chosen = null;
    drawFocus();
    if (key === null && groupKeys === null) return;
    groupKeys = key === null ? null : [key];
    link.send({ channel: "select", keys: groupKeys ?? [] });
  }

  /** Circle the nodes of the key the link group hovers. */
  function drawLinkHover() {
    const r = renderer;
    const shapes: { x: number; y: number; r: number }[] = [];
    if (r && hoverKey !== null) {
      for (const node of nodesOfKeys([hoverKey])) {
        const d = r.getNodeDisplayData(node);
        if (!d || d.hidden) continue;
        const p = r.framedGraphToViewport(d);
        if (p.x < 0 || p.x > area.width || p.y < 0 || p.y > area.height) {
          continue;
        }
        shapes.push({ x: p.x, y: p.y + area.top, r: r.scaleSize(d.size) + 3 });
      }
    }
    linkLayer.draw(shapes, theme.foreground, theme.background);
  }

  const lastPointer = { x: 0, y: 0 };
  const onMove = (e: MouseEvent) => {
    lastPointer.x = e.clientX;
    lastPointer.y = e.clientY;
  };
  el.addEventListener("mousemove", onMove);

  /** The given levels of the node groups, as text. */
  function groupLevels(): string[] {
    const given = data.meta?.nodeGroupLevels as unknown[] | undefined;
    return Array.isArray(given) ? groupOrder(undefined, given) : [];
  }

  /** The node groups in the order they take their colours. */
  function groups(): string[] {
    return groupOrder(
      data.meta?.nodeGroup as unknown[] | undefined,
      groupLevels(),
    );
  }

  /** The given palette, or the theme palette sized to the node groups. */
  function paletteColors(): string[] {
    if (opts.palette?.length) return opts.palette;
    // Missing groups (null, NaN, "") take the default node colour.
    return categoricalColors(theme.categorical, groups().length);
  }

  /**
   * `colour` as sigma reads it: hex or rgba(), with var() and currentColor
   * read inside the element. Sigma draws any other colour black; one that
   * paints nothing comes back clear.
   */
  function sigmaColour(colour: string): string {
    return plainColour(colour, el) ?? "rgba(0, 0, 0, 0)";
  }

  /**
   * The colour of an edge with no colour of its own (see edgeColour). The
   * build, the renderer, readColours and recolour all take it from here,
   * so recolour finds the edges of the default colour by the one the last
   * build gave them.
   */
  function defaultEdge(): string {
    return edgeColour(theme, opts.defaultEdgeColor, el);
  }

  /** The colour of each node group, in the order of {@link groups}. */
  function groupColours(): (group: string | undefined) => string {
    return groupColorResolver(
      paletteColors().map(sigmaColour),
      sigmaColour(opts.defaultNodeColor),
      groups(),
    );
  }

  /**
   * A reader of the colours of the `color` column, as sigma reads them:
   * hex sigma reads as it is, and each other distinct colour once (see
   * sigmaColour), so one that paints nothing is clear, not black.
   */
  function edgeColourReader(): (colour: string) => string {
    const read = new Map<string, string>();
    return (colour) => {
      // Hex sigma reads goes as it is: a read takes a canvas, and a colour
      // scale gives each of thousands of edges a colour of its own.
      const given = colour.trim();
      if (SIGMA_HEX.test(given)) return given;
      let out = read.get(colour);
      if (out === undefined) {
        out = sigmaColour(colour);
        read.set(colour, out);
      }
      return out;
    };
  }

  /**
   * The colours of the `color` column of the edges, or of the `nodeColor`
   * column of the nodes, that depend on the page, var() and currentColor,
   * as read now.
   */
  function pageEdgeColours(
    given: unknown = data.columns.color as unknown,
  ): string[] {
    if (!Array.isArray(given)) return [];
    const page = new Set<string>();
    for (const c of given) {
      if (typeof c === "string" && /var\(|currentcolor/i.test(c)) page.add(c);
    }
    return [...page].map((c) => `${c}=${sigmaColour(c)}`);
  }

  /**
   * The colours the graph is drawn with, as read inside the element: the
   * group palette, the default node and edge colours, the hover colours
   * and the edge colours that depend on the page.
   */
  function readColours(): string {
    return JSON.stringify([
      paletteColors().map(sigmaColour),
      sigmaColour(opts.defaultNodeColor),
      defaultEdge(),
      hoverColours(theme, el),
      pageEdgeColours(),
      pageEdgeColours(data.meta?.nodeColor),
      plainColour(theme.muted, el),
    ]);
  }
  /** The colours of the last build or recolour, from readColours. */
  let drawnColours = "";

  /**
   * Give the nodes and the edges the colours read now, an edge with a
   * colour of its own reading it again, and the renderer its new default
   * and hover colours, in place. The
   * graph, its layout, the camera and a hover stay as they are. A new
   * renderer started at the first view, and never sent leaveNode for the
   * node hovered in the old one, so its tooltip and dimming stayed. The
   * groups keep the order of their levels, in the colours and the legend.
   */
  function recolour(colours: string) {
    const colorFor = groupColours();
    const at = nodeColourAt();
    graph.forEachNode((node, attrs) => {
      graph.setNodeAttribute(
        node,
        "color",
        at?.(attrs.row as number) ??
          colorFor(attrs.group as string | undefined),
      );
    });
    // An edge with a colour of its own reads it again; any other takes
    // the default colour.
    const edge = defaultEdge();
    const readEdge = edgeColourReader();
    graph.forEachEdge((key, attrs) => {
      const raw = attrs.rawColor as string | undefined;
      graph.setEdgeAttribute(
        key,
        "color",
        raw === undefined ? edge : readEdge(raw),
      );
    });
    legend = groupEntries(colorFor);
    drawnColours = colours;
    hover = hoverColours(theme, el);
    halo = plainColour(theme.background, el);
    leader = plainColour(theme.muted, el) ?? hover.label;
    hoverEdge = sigmaColour(opts.defaultNodeColor);
    renderer?.setSetting(
      "defaultNodeColor",
      sigmaColour(opts.defaultNodeColor),
    );
    renderer?.setSetting("defaultEdgeColor", edge);
    renderer?.setSetting("labelColor", { color: hover.label });
  }

  function buildAndLayout(layout = true): {
    graph: Graph;
    dropped: EdgeDrops;
    colorFor: (group: string | undefined) => string;
  } {
    const colorFor = groupColours();
    const { graph: g, dropped } = buildGraph(data, {
      defaultNodeColor: sigmaColour(opts.defaultNodeColor),
      defaultEdgeColor: defaultEdge(),
      readEdgeColor: edgeColourReader(),
      defaultNodeSize: opts.defaultNodeSize,
      directed: opts.directed,
      colorFor,
      nodeColorAt: nodeColourAt(),
      forcedLabels: forcedIds(),
    });
    if (layout && needsLayout(data, opts.layout)) {
      runForceAtlas2(g, opts.iterations);
    }
    return { graph: g, dropped, colorFor };
  }

  /** Warn once per render when edges were left out, so a caller is not shown an
   * incomplete graph without notice (unknown endpoint, self-loop, parallel). */
  function reportDropped(dropped: EdgeDrops) {
    if (dropped.missingCoords) {
      console.warn(
        `plotomics network: ${dropped.missingCoords} node(s) had no x or y ` +
          "and were placed at the centre of the others.",
      );
    }
    const total =
      dropped.missingEndpoint + dropped.selfLoop + dropped.duplicate;
    if (total === 0) return;
    console.warn(
      `plotomics network: dropped ${total} edge(s): ` +
        `${dropped.missingEndpoint} with an unknown endpoint, ` +
        `${dropped.selfLoop} self-loop(s), ` +
        `${dropped.duplicate} parallel or duplicate.`,
    );
  }

  /**
   * The renderer's settings that follow the options and the theme, and
   * that a restyle sets again in place.
   */
  function styleSettings() {
    const labelSize = textSizes(theme).label;
    return {
      stagePadding: stagePadding(),
      defaultNodeColor: sigmaColour(opts.defaultNodeColor),
      defaultEdgeColor: defaultEdge(),
      labelColor: { color: hover.label },
      labelFont: theme.fontFamily,
      labelSize,
      // Sigma shows a set number of labels per grid cell, 100 px wide by
      // default. The cell grows with the labels, so larger text is not more
      // crowded. A label whose letters would still run into those of
      // another is left out, the label of the smaller node first.
      labelGridCellSize: Math.round((100 * labelSize) / 11),
      labelRenderedSizeThreshold: opts.labelThreshold,
    };
  }

  function makeRenderer() {
    renderer?.kill();
    boundsSet = "";
    // Sigma draws its first frame while it is created, before the
    // listeners below are on, so the labels of the old renderer go now,
    // and those of the first frame are drawn once the listeners are on.
    frameLabels.clear();
    hover = hoverColours(theme, el);
    halo = plainColour(theme.background, el);
    leader = plainColour(theme.muted, el) ?? hover.label;
    hoverEdge = sigmaColour(opts.defaultNodeColor);
    renderer = new Sigma(graph, host, {
      ...styleSettings(),
      // The padding can take the whole element, which leaves sigma's
      // container no width or height. Sigma would throw there; with this
      // setting it draws 1 px canvases, which the host hides.
      allowInvalidContainer: true,
      defaultDrawNodeLabel: frameLabels.collect,
      // The hovered label goes on the side its label is on.
      defaultDrawNodeHover: (context, data, settings) =>
        drawNodeHover(
          context,
          data,
          settings,
          hover.box,
          frameLabels.wasLeft((data as { key?: string }).key ?? ""),
        ),
      renderLabels: true,
      // Directed graphs draw arrowheads via sigma's arrow edge program.
      ...(opts.directed
        ? {
            defaultEdgeType: "arrow",
            edgeProgramClasses: { arrow: EdgeArrowProgram },
          }
        : {}),
    });

    applyBounds();
    // The reset button shows while the camera is away from home. A new
    // renderer starts at home.
    resetButton.show(false);
    renderer.getCamera().on("updated", (state) => {
      resetButton.show(!atHome(state));
    });
    // A double-click goes back to the whole graph, in place of sigma's
    // zoom in.
    const onDoubleClick = (e: { preventSigmaDefault(): void }) => {
      e.preventSigmaDefault();
      resetView();
    };
    renderer.on("doubleClickStage", onDoubleClick);
    renderer.on("doubleClickNode", onDoubleClick);

    // The focus canvas goes over sigma's labels, under its hover layers.
    renderer.getCanvases().hovers?.before(focus);
    faded = false;
    renderer.on("beforeRender", () => frameLabels.clear());
    renderer.on("afterRender", () => {
      frameLabels.draw(true, renderer, halo, leader);
      drawFocus();
      drawLinkHover();
    });
    frameLabels.draw(true, renderer, halo, leader);
    drawFocus();
    drawLinkHover();
    // A hover draws the node's neighbours and their edges on the focus
    // canvas, and fades sigma's canvases, so sigma processes no node or
    // edge again; sigma draws the node itself on its hover layers.
    renderer.on("enterNode", ({ node }) => {
      hovered = node;
      neighborSet = new Set(graph.neighbors(node));
      drawFocus();
      showTip(node);
      shareHover(node);
    });
    renderer.on("leaveNode", () => {
      hovered = null;
      neighborSet = new Set();
      drawFocus();
      tooltip.hide();
      shareHover(null);
    });
    // Clicking a node reports its id through onSelect. In Shiny the runtime
    // injects a handler that pushes the id to input$<outputId>_selected, so a
    // host app can react to the selection; outside Shiny this is a no-op.
    // In a link group the node is selected, here and in the other plots.
    renderer.on("clickNode", ({ node }) => {
      opts.onSelect?.(node);
      shareSelect(node);
    });
    // Clicking the empty canvas clears the selection, and a group pinned
    // from the legend.
    renderer.on("clickStage", () => {
      opts.onSelect?.(null);
      emphasis.click(null);
      shareSelect(null);
    });
  }

  /**
   * The box in graph coordinates that the home view shows, which a bounded
   * pan keeps the view inside, or null while sigma's container has no size.
   * It follows the size of the container, so a resize reads it again.
   */
  function homeBox(): { x: [number, number]; y: [number, number] } | null {
    if (!renderer) return null;
    const { width: w, height: h } = renderer.getDimensions();
    if (!(w > 0 && h > 0)) return null;
    const a = renderer.viewportToGraph({ x: 0, y: 0 }, { cameraState: HOME });
    const b = renderer.viewportToGraph({ x: w, y: h }, { cameraState: HOME });
    if (![a.x, a.y, b.x, b.y].every(Number.isFinite)) return null;
    return {
      x: [Math.min(a.x, b.x), Math.max(a.x, b.x)],
      y: [Math.min(a.y, b.y), Math.max(a.y, b.y)],
    };
  }

  /**
   * Sigma's camera bounds, from boundedView: the ratio of the camera stays
   * from MIN_VIEW_SHARE (zoomed in) to 1 (the home view), and its pan
   * boundaries keep the view inside the box the home view shows. Sigma
   * applies them to every camera state, a wheel zoom, a drag and its
   * glide included, so the view never leaves them. With boundedView false
   * the camera moves freely, as sigma's defaults let it.
   *
   * New settings make sigma index the whole graph again, which takes tens
   * of ms at 20,000 edges, so bounds the renderer has already are not set
   * again. Returns whether new bounds were set, and the graph indexed.
   */
  function applyBounds(): boolean {
    if (!renderer) return false;
    const on = opts.boundedView !== false;
    const box = on ? homeBox() : null;
    const key = JSON.stringify([on, box]);
    if (key === boundsSet) return false;
    boundsSet = key;
    renderer.setSettings({
      minCameraRatio: on ? MIN_VIEW_SHARE : null,
      maxCameraRatio: on ? 1 : null,
      cameraPanBoundaries: box ? { boundaries: box, tolerance: 0 } : null,
    });
    return true;
  }

  /**
   * Draw the graph now, after a change of size or style. Sigma indexes the
   * graph again and draws it, unless `indexed`: applyBounds() has just set
   * new bounds, which indexed it, and it is only drawn. A refresh with an
   * empty partial graph draws without indexing.
   */
  function redraw(indexed: boolean) {
    if (!renderer) return;
    if (indexed) {
      renderer.refresh({
        partialGraph: { nodes: [], edges: [] },
        skipIndexation: true,
      });
    } else {
      renderer.refresh();
    }
  }

  /** Move the camera back to the home view, unless it is there. */
  function resetView() {
    const camera = renderer?.getCamera();
    if (!camera || atHome(camera.getState())) return;
    void camera.animate(HOME, { duration: RESET_MS });
  }

  /**
   * Room sigma keeps between the node centres and the edges of the plot
   * box. Sigma keeps 30 px of its own; the theme padding now gives part of
   * it, so sigma keeps 30 px less the smallest side of the padding, and the
   * total stays 30 px with the default. It never keeps less than the
   * radius of the largest node and the 2 px of its hover box, nor less
   * than the label size and 4 px, so the label and the hover box of a node
   * at the edge are not cut.
   */
  function stagePadding(): number {
    const p = plot.padding;
    let largest = 0;
    graph.forEachNode((_, attrs) => {
      const size = Number(attrs.size);
      if (Number.isFinite(size) && size > largest) largest = size;
    });
    const pad = Math.min(p.top, p.right, p.bottom, p.left);
    const label = textSizes(theme).label;
    return Math.max(
      Math.ceil(largest + 2),
      Math.ceil(label + 4),
      STAGE_PADDING - pad,
    );
  }

  /** Where the legend goes now: "none" for none, or one it does not know. */
  function legendPosition(): LegendPosition {
    const p = opts.legendPosition;
    if (!opts.showLegend) return "none";
    return p === "right" || p === "top" || p === "bottom" ? p : "none";
  }

  /**
   * The colour bar of the node values, laid out for the plot box of now,
   * where the legend goes, or null for none: with no value column, or with
   * no room for a bar. It takes the room a legend of the groups takes. At
   * the right it leaves `reserve` px under it, for the size key.
   */
  function layoutValueLegend(reserve = 0): RampLegendBox | null {
    const position = legendPosition();
    if (position === "none" || legendKind() !== "ramp") return null;
    if (!(width > 0 && height > 0)) return null;
    const domain = valueDomain();
    if (!domain) return null;
    const right = position === "right";
    const box = layoutRampLegend({
      position,
      color: ramp(opts.colormap),
      ticks: linearRampTicks(domain[0], domain[1]),
      title: opts.legendTitle ?? VALUE_TITLE,
      missing: missingValues()
        ? { label: MISSING_LABEL, color: MISSING_GREY }
        : null,
      maxWidth: right
        ? Math.floor(width * MAX_LEGEND_SHARE) - 2 * LEGEND_PAD
        : width,
      maxHeight: right
        ? height - LEGEND_PAD / 2 - reserve
        : Math.floor(height * LEGEND_ROW_SHARE),
      theme,
    });
    return box.width > 0 && box.height > 0 ? box : null;
  }

  /**
   * The legend of the node groups, laid out for the plot box of now, or
   * null for none: with no groups, with no room for one entry, or when
   * the width cannot show a few characters of every name (see
   * layoutLegend). At the right it takes at most MAX_LEGEND_SHARE of the
   * width, or WIDE_LEGEND_SHARE when a name would be cut at that, and above
   * or below at most LEGEND_ROW_SHARE of the height.
   */
  function layoutGroupLegend(): LegendBox | null {
    const position = legendPosition();
    if (position === "none" || legend.length === 0) return null;
    if (!(width > 0 && height > 0)) return null;
    const right = position === "right";
    const tail = legend.find((e) => e.missing);
    const spec = (share: number): LegendSpec => ({
      items: legend
        .filter((e) => !e.missing)
        .map((e) => ({ key: e.label, label: e.label, color: e.color })),
      missing: tail
        ? { key: MISSING_KEY, label: tail.label, color: tail.color }
        : null,
      max: LEGEND_MAX,
      position,
      shape: "circle",
      ...(opts.legendTitle ? { title: opts.legendTitle } : {}),
      maxWidth: right ? Math.floor(width * share) - 2 * LEGEND_PAD : width,
      maxHeight: right
        ? height - LEGEND_PAD / 2
        : Math.floor(height * LEGEND_ROW_SHARE),
      theme,
    });
    let box = layoutLegend(spec(MAX_LEGEND_SHARE));
    if (right && legendCutsNames(box, spec(MAX_LEGEND_SHARE))) {
      const wide = layoutLegend(spec(WIDE_LEGEND_SHARE));
      if (wide.width > 0 && wide.height > 0) box = wide;
    }
    return box.width > 0 && box.height > 0 ? box : null;
  }

  /**
   * Lay the legend out, size the graph to the plot box less the legend's
   * room, and draw the legend.
   */
  function layout() {
    const position = legendPosition();
    const key =
      position === "none" || !(width > 0 && height > 0)
        ? null
        : sizeKeyEntries(opts.sizeKey);
    // At the right the colour bar leaves room under it for the size key,
    // when both fit; with room for one, the bar stays and the key goes.
    let reserve = 0;
    if (key && position === "right") {
      const k = layoutSizeKey(
        key,
        false,
        Math.floor(width * MAX_LEGEND_SHARE) - 2 * LEGEND_PAD,
        height - LEGEND_PAD,
        keyText(),
      );
      // The bar rounds its height up to a whole px: one px more keeps the
      // last row of the key.
      if (k.width > 0) {
        reserve = Math.ceil(k.height) + 1 + KEY_GAP + LEGEND_PAD / 2;
      }
    }
    rampBox = layoutValueLegend(reserve);
    if (!rampBox && reserve > 0) rampBox = layoutValueLegend();
    legendBox = rampBox ? null : layoutGroupLegend();
    const box = rampBox ?? legendBox;
    sizeBox = null;
    let top = 0;
    let w = width;
    let h = height;
    if (position === "right" && (box || key)) {
      // One column at the right: the colour bar or the legend, and the size
      // key under it, both from the left edge of the column.
      const above = box ? box.height + KEY_GAP : 0;
      if (key) {
        const k = layoutSizeKey(
          key,
          false,
          Math.floor(width * MAX_LEGEND_SHARE) - 2 * LEGEND_PAD,
          height - LEGEND_PAD - above,
          keyText(),
        );
        if (k.width > 0) sizeBox = k;
      }
      const column = Math.max(box?.width ?? 0, sizeBox?.width ?? 0);
      const x = width - LEGEND_PAD - column;
      legendAt = [x, LEGEND_PAD / 2];
      sizeAt = [x, LEGEND_PAD / 2 + above];
      if (column > 0) w = width - column - 2 * LEGEND_PAD;
    } else if (position === "top" || position === "bottom") {
      // A band: the colour bar or the legend, and the size key beside it on
      // its line, or on a line of its own under it when the line has no
      // room for all of the key.
      const maxH = Math.floor(height * LEGEND_ROW_SHARE);
      let keyAt: [number, number] = [0, 0];
      if (key) {
        const after = box ? box.width + BAND_KEY_GAP : 0;
        const whole = layoutSizeKey(
          key,
          true,
          Number.POSITIVE_INFINITY,
          maxH,
          keyText(),
        ).width;
        if (!box || after + whole <= width) {
          const k = layoutSizeKey(key, true, width - after, maxH, keyText());
          if (k.width > 0) {
            sizeBox = k;
            keyAt = [after, 0];
          }
        } else {
          const k = layoutSizeKey(key, true, width, maxH, keyText());
          if (k.width > 0) {
            sizeBox = k;
            keyAt = [0, box.height + BAND_ROW_GAP];
          }
        }
      }
      const band = Math.max(
        box?.height ?? 0,
        sizeBox ? keyAt[1] + sizeBox.height : 0,
      );
      const y0 = position === "top" ? 0 : height - band;
      legendAt = [0, y0];
      sizeAt = [keyAt[0], y0 + keyAt[1]];
      if (band > 0 && position === "top") {
        top = band + LEGEND_GAP;
        h = height - top;
      } else if (band > 0) h = height - band - LEGEND_GAP;
    }
    area = { top, width: Math.max(0, w), height: Math.max(0, h) };
    host.style.top = `${area.top}px`;
    host.style.width = `${area.width}px`;
    host.style.height = `${area.height}px`;
    svg.setAttribute("width", String(width));
    svg.setAttribute("height", String(height));
    linkLayer.size(width, height);
    drawGroupLegend();
    resetButton.place(
      { left: 0, top: area.top, width: area.width, height: area.height },
      theme,
    );
  }

  /** Draw the legend where its position puts it; with none, take it away. */
  function drawGroupLegend() {
    legendShown?.element.remove();
    legendShown = null;
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const [x, y] = legendAt;
    if (rampBox) {
      drawRampLegend(svg, rampBox, { x, y, id: rampId });
    } else if (legendBox) {
      legendShown = drawLegend(svg, legendBox, {
        x,
        y,
        active: emphasis.active,
        onHover: (key) => emphasis.hover(key),
        onClick: (key) => emphasis.click(key),
      });
    }
    drawSizeKey();
    hideUnreadableColours(el, theme, svg);
  }

  /** How the size key measures, fits and writes its text. */
  function keyText() {
    const size = textSizes(theme).label;
    return {
      size,
      width: (s: string, weight: string) =>
        textWidth(s, size, theme.fontFamily, weight),
      fit: (s: string, max: number, weight: string) =>
        fitText(s, max, size, theme.fontFamily, weight),
      format: formatValue,
    };
  }

  /**
   * Draw the size key at its corner: the title in semibold muted text, as
   * the colour bar's, and each circle and its value in the muted colour.
   */
  function drawSizeKey() {
    const key = sizeBox;
    if (!key) return;
    const size = textSizes(theme).label;
    const g = document.createElementNS(SVG_NS, "g");
    g.setAttribute("data-size-key", "");
    g.setAttribute("transform", `translate(${sizeAt[0]} ${sizeAt[1]})`);
    const text = (t: { text: string; x: number; y: number }, weight = "") => {
      const node = document.createElementNS(SVG_NS, "text");
      node.setAttribute("x", String(t.x));
      node.setAttribute("y", String(t.y));
      node.setAttribute("fill", theme.muted);
      node.setAttribute("font-family", theme.fontFamily);
      node.setAttribute("font-size", String(size));
      if (weight) node.setAttribute("font-weight", weight);
      node.textContent = t.text;
      return node;
    };
    if (key.title) g.appendChild(text(key.title, "600"));
    for (const d of key.dots) {
      const c = document.createElementNS(SVG_NS, "circle");
      c.setAttribute("cx", String(d.cx));
      c.setAttribute("cy", String(d.cy));
      c.setAttribute("r", String(d.r));
      c.setAttribute("fill", theme.muted);
      c.setAttribute("fill-opacity", "0.35");
      c.setAttribute("stroke", theme.muted);
      c.setAttribute("stroke-width", "1");
      g.appendChild(c);
      g.appendChild(text(d.label));
    }
    svg.appendChild(g);
  }

  /** The legend key of a node's group: MISSING_KEY for none. */
  function groupKey(group: unknown): string {
    return group === undefined || group === null || group === ""
      ? MISSING_KEY
      : String(group);
  }

  /**
   * Clear an emphasis whose group the legend no longer has, after new
   * data or options.
   */
  function keepEmphasis() {
    members = null;
    const active = emphasis.active;
    if (active === null) return;
    const keys = legend.map((e) => (e.missing ? MISSING_KEY : e.label));
    if (!legendBox || !keys.includes(active)) emphasis.clear();
  }

  /**
   * What a hover, an emphasis or a selection keeps at full colour: for a
   * hover, the neighbours of the node and its edges, in the hover edge
   * colour (sigma draws the node itself on its hover layers); for an
   * emphasis, the nodes of the group and the edges between them; for a
   * selection, the nodes selected and the edges between them, each with
   * its label where it has room. Null for none.
   */
  function focusItems(): {
    nodes: string[];
    edges: string[];
    edgeColour: string | null;
    allLabels?: boolean;
  } | null {
    if (hovered !== null && graph.hasNode(hovered)) {
      return {
        nodes: [...neighborSet],
        edges: graph.edges(hovered),
        edgeColour: hoverEdge,
      };
    }
    const key = emphasis.active;
    if (key === null) return selectionItems();
    if (!members || members.graph !== graph || members.key !== key) {
      const nodes: string[] = [];
      graph.forEachNode((node, attrs) => {
        if (groupKey(attrs.group) === key) nodes.push(node);
      });
      const inGroup = new Set(nodes);
      const edges: string[] = [];
      graph.forEachEdge((edge, _attrs, source, target) => {
        if (inGroup.has(source) && inGroup.has(target)) edges.push(edge);
      });
      members = { graph, key, nodes, edges };
    }
    return { nodes: members.nodes, edges: members.edges, edgeColour: null };
  }

  /** The nodes selected and the edges between them, or null for none. */
  function selectionItems(): {
    nodes: string[];
    edges: string[];
    edgeColour: null;
    allLabels: boolean;
  } | null {
    const ids = linkSelected;
    if (!ids) return null;
    if (!chosen || chosen.graph !== graph || chosen.ids !== ids) {
      const nodes = ids.filter((id) => graph.hasNode(id));
      const inSet = new Set(nodes);
      const between = new Set<string>();
      if (nodes.length > 1) {
        for (const node of nodes) {
          graph.forEachEdge(node, (edge, _attrs, source, target) => {
            if (inSet.has(source) && inSet.has(target)) between.add(edge);
          });
        }
      }
      chosen = { graph, ids, nodes, edges: [...between] };
    }
    return {
      nodes: chosen.nodes,
      edges: chosen.edges,
      edgeColour: null,
      allLabels: true,
    };
  }

  /** Fade sigma's canvases, or show them in full again. */
  function fadeSigma(on: boolean) {
    if (on === faded || !renderer) return;
    faded = on;
    const canvases = renderer.getCanvases();
    for (const id of FADED_LAYERS) {
      const c = canvases[id];
      if (c) c.style.opacity = on ? String(FADED_OPACITY) : "";
    }
  }

  /**
   * Draw what a hover or an emphasis keeps (see focusItems) on the focus
   * canvas, over sigma's faded canvases: the edges, then the nodes, then
   * the labels of the nodes sigma labels at this zoom, each over a halo,
   * with no label over another. With neither, clear it and show sigma's
   * canvases in full. Sigma draws nothing again for it.
   */
  function drawFocus() {
    const r = renderer;
    const items = r ? focusItems() : null;
    fadeSigma(items !== null);
    if (!r) return;
    const { width: w, height: h } = r.getDimensions();
    const ratio = window.devicePixelRatio || 1;
    const cw = Math.max(1, Math.round(w * ratio));
    const ch = Math.max(1, Math.round(h * ratio));
    if (focus.width !== cw || focus.height !== ch) {
      focus.width = cw;
      focus.height = ch;
      focus.style.width = `${w}px`;
      focus.style.height = `${h}px`;
    }
    const ctx = focus.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!items) return;
    const settings = r.getSettings();
    const at = (node: string) => {
      const d = r.getNodeDisplayData(node);
      if (!d || d.hidden) return null;
      const p = r.framedGraphToViewport(d);
      return { ...d, key: node, x: p.x, y: p.y, size: r.scaleSize(d.size) };
    };
    // The edges, as sigma draws them: straight, with an arrowhead at the
    // target in a directed graph.
    const thin = settings.minEdgeThickness ?? 1;
    for (const edge of items.edges) {
      const e = r.getEdgeDisplayData(edge);
      if (!e || e.hidden) continue;
      const a = at(graph.source(edge));
      const b = at(graph.target(edge));
      if (!a || !b) continue;
      const lw = Math.max(thin, r.scaleSize(e.size));
      const colour = items.edgeColour ?? e.color;
      ctx.strokeStyle = colour;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      if (opts.directed) drawArrowHead(ctx, a, b, lw, colour);
    }
    const nodes = items.nodes
      .map(at)
      .filter((d): d is NonNullable<ReturnType<typeof at>> => d !== null);
    for (const d of nodes) {
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.size, 0, Math.PI * 2);
      ctx.fill();
    }
    // The labels sigma would draw at this zoom, larger nodes first, or
    // those of every node of a selection; a label that always shows keeps
    // its place of the frame.
    const labels: (LabelCandidate & {
      text: string;
      x: number;
      baseline: number;
    })[] = [];
    const forced: ForcedSpot[] = [];
    for (const d of nodes) {
      const spot = frameLabels.spot(d.key);
      if (spot) {
        forced.push(spot);
        continue;
      }
      if (!d.label) continue;
      if (!items.allLabels && d.size < settings.labelRenderedSizeThreshold) {
        continue;
      }
      if (d.x < 0 || d.x > w || d.y < 0 || d.y > h) continue;
      const place = labelPlace(ctx, d, settings, frameLabels.wasLeft(d.key));
      labels.push({
        box: place.box,
        size: d.size,
        shown: frameLabels.wasShown(d.key),
        text: d.label,
        x: place.x,
        baseline: place.baseline,
      });
    }
    ctx.font = `${settings.labelWeight} ${settings.labelSize}px ${settings.labelFont}`;
    const taken = forced.map((s) => s.box);
    for (const i of clearLabels(labels, LABEL_GAP, taken)) {
      const label = labels[i] as (typeof labels)[number];
      drawHaloText(ctx, label.text, label.x, label.baseline, halo);
      ctx.fillStyle = settings.labelColor.color ?? "#000";
      ctx.fillText(label.text, label.x, label.baseline);
    }
    drawForced(ctx, forced, halo, leader);
  }

  function showTip(node: string) {
    const label = graph.getNodeAttribute(node, "label") as string | undefined;
    const group = graph.getNodeAttribute(node, "group") as string | undefined;
    const deg = graph.degree(node);
    const value = graph.getNodeAttribute(node, "value") as number | undefined;
    const parts = [`<b>${escapeHtml(label ?? node)}</b>`];
    if (group) parts.push(`group: ${escapeHtml(group)}`);
    if (value !== undefined) {
      const name = opts.legendTitle ?? VALUE_TITLE;
      const text = Number.isFinite(value) ? formatValue(value) : MISSING_LABEL;
      parts.push(`${escapeHtml(name)}: ${text}`);
    }
    parts.push(`degree: ${deg}`);
    tooltip.show(parts.join("<br/>"), lastPointer.x, lastPointer.y);
  }

  function applyData() {
    hovered = null;
    neighborSet = new Set();
    // The new renderer never sends leaveNode for the old one's hovered node.
    tooltip.hide();
    const built = buildAndLayout();
    graph = built.graph;
    legend = groupEntries(built.colorFor);
    drawnColours = readColours();
    reportDropped(built.dropped);
    keepSelection();
    // Sigma reads the size of its container when it is created.
    layout();
    keepEmphasis();
    makeRenderer();
  }

  /** The nodes of the selection of the link group, in the graph of now. */
  function keepSelection() {
    chosen = null;
    linkSelected = groupKeys ? nodesOfKeys(groupKeys) : null;
  }

  /**
   * Build the graph again from the data and the options of now, with the
   * nodes where they are drawn now, and hand it to the renderer: no layout
   * runs, and the camera stays. For new colours, labels, groups, sizes or
   * text, and for any option that leaves the nodes where they are. With
   * `report`, the edges left out are counted again, for new data.
   */
  function restyle(report: boolean) {
    if (!renderer) {
      applyData();
      return;
    }
    hovered = null;
    neighborSet = new Set();
    tooltip.hide();
    const built = buildAndLayout(false);
    copyPositions(graph, built.graph);
    graph = built.graph;
    legend = groupEntries(built.colorFor);
    drawnColours = readColours();
    if (report) reportDropped(built.dropped);
    keepSelection();
    hover = hoverColours(theme, el);
    halo = plainColour(theme.background, el);
    leader = plainColour(theme.muted, el) ?? hover.label;
    hoverEdge = sigmaColour(opts.defaultNodeColor);
    // The legend can change size, and the graph's room with it.
    layout();
    keepEmphasis();
    renderer.setSettings(styleSettings());
    renderer.setGraph(graph);
    renderer.resize();
    redraw(applyBounds());
  }

  // Initial render.
  {
    const m = measure(el);
    fitBox(m.width, m.height);
    applyData();
    link.join(opts.linkGroup, opts.linkChannels);
  }

  const instance: NetworkInstance = {
    setData(next) {
      const prev = data;
      data = next;
      // New data starts with no group picked out.
      emphasis.clear();
      // Data that places the nodes alike, as a Shiny app that draws the
      // plot again sends, keeps the layout and the view.
      if (renderer && sameLayoutData(prev, next)) restyle(true);
      else applyData();
    },
    setOptions(next) {
      const before = opts;
      const prev: LayoutOptions = { ...opts };
      opts = mergeOptions(opts, next);
      theme = resolveTheme(opts.theme);
      fitBox();
      // Another link group shares another selection; a new link key finds
      // the nodes of the selection again.
      if (opts.linkGroup !== before.linkGroup) {
        groupKeys = null;
        linkSelected = null;
        chosen = null;
      } else if (opts.linkKey !== before.linkKey) keepSelection();
      link.join(opts.linkGroup, opts.linkChannels);
      if (renderer && linkOnly(before, opts)) {
        drawFocus();
        drawLinkHover();
        return;
      }
      // New padding, as a title block that grows sends, or a new place for
      // the legend, only moves the graph: as a resize does, with no new
      // graph and no layout.
      if (renderer && placementOnly(before, opts)) {
        layout();
        keepEmphasis();
        renderer.resize();
        applyBounds();
        renderer.refresh();
        return;
      }
      // Only an option that moves the nodes lays the graph out again; any
      // other restyles it in place, and the view stays.
      if (layoutChanged(data, prev, opts)) applyData();
      else restyle(false);
    },
    resize(w, h) {
      fitBox(w, h);
      // Sigma cannot read var(), so its colours were read inside the
      // element. A custom property the page changed since takes its new
      // value here, as the canvas plots take it when they draw again.
      const colours = readColours();
      if (colours !== drawnColours) recolour(colours);
      layout();
      renderer?.resize();
      // The box the home view shows follows the size of the graph.
      redraw(applyBounds());
    },
    resetView() {
      resetView();
    },
    exportSVG() {
      // Sigma is WebGL; a true vector export is not available. Embed the
      // composited raster inside an <svg>, with the legend over it as vector,
      // so callers get a single figure asset.
      const canvas = compositeCanvas();
      if (!canvas) return null;
      const out = svg.cloneNode(true) as SVGSVGElement;
      out.removeAttribute("style");
      const img = document.createElementNS(SVG_NS, "image");
      img.setAttribute("x", "0");
      img.setAttribute("y", String(area.top));
      img.setAttribute("width", String(area.width));
      img.setAttribute("height", String(area.height));
      img.setAttributeNS(XLINK_NS, "xlink:href", canvas.toDataURL("image/png"));
      out.insertBefore(img, out.firstChild);
      // The theme padding goes around the plot, with the background under
      // all of it.
      return serializeSVG(
        padSVG(out, width, height, plot.padding, theme.background, el),
      );
    },
    async exportPNG(scale = 2) {
      const layers = sigmaLayers();
      if (!layers) return null;
      // compositePNG copies the canvases before it first waits, while they
      // still hold the frame drawn above.
      return compositePNG({
        width,
        height,
        scale,
        padding: plot.padding,
        background: theme.background,
        element: el,
        layers: layers.map((canvas) => ({
          canvas,
          x: 0,
          y: area.top,
          width: area.width,
          height: area.height,
        })),
        overlay: svg.firstChild ? svg : null,
      });
    },
    destroy() {
      link.leave();
      linkLayer.remove();
      releaseContainer(el);
      el.removeEventListener("mousemove", onMove);
      tooltip.destroy();
      renderer?.kill();
      renderer = null;
      focus.remove();
      plot.remove();
    },
  };

  /**
   * Sigma's canvases in its own stacking order, freshly drawn, or null when
   * there is nothing to export.
   */
  function sigmaLayers(): HTMLCanvasElement[] | null {
    // A hidden container (a collapsed notebook output), or a plot box the
    // padding takes whole, has no size: there is nothing to export.
    if (!renderer || host.offsetWidth === 0 || host.offsetHeight === 0) {
      return null;
    }
    // Sigma's WebGL layers do not keep their drawing buffer, so a copy taken
    // after the frame was shown reads a cleared canvas. refresh() renders
    // synchronously, and the caller copies the canvases before the browser
    // clears them.
    try {
      renderer.refresh();
    } catch {
      return null;
    }
    // A hover or an emphasis fades sigma's canvases by their CSS opacity,
    // which a copy does not keep, so the export takes faded copies, and
    // the focus canvas over them.
    const canvases: Record<string, HTMLCanvasElement | undefined> = {
      ...renderer.getCanvases(),
      focus,
    };
    const layers: HTMLCanvasElement[] = [];
    for (const id of LAYER_ORDER) {
      const c = canvases[id];
      if (!c || (id === "focus" && !faded)) continue;
      layers.push(faded && FADED_LAYERS.has(id) ? fadedCopy(c) : c);
    }
    return layers.length ? layers : null;
  }

  /** Flatten sigma's WebGL/canvas layers into one raster canvas over the theme
   * background so the SVG export holds edges, nodes and labels together. */
  function compositeCanvas(): HTMLCanvasElement | null {
    const layers = sigmaLayers();
    if (!layers) return null;
    const out = document.createElement("canvas");
    out.width = layers[0]!.width;
    out.height = layers[0]!.height;
    const ctx = out.getContext("2d");
    if (!ctx) return null;
    if (setCanvasColour(ctx, "fillStyle", theme.background, el)) {
      ctx.fillRect(0, 0, out.width, out.height);
    }
    for (const c of layers) ctx.drawImage(c, 0, 0);
    return out;
  }

  return guardDestroy(instance);
};

// The plot, with the title, the subtitle and the caption of
// TitleOptions drawn around it.
export const createNetwork = withTitles(createUntitled);

// ---- small utilities ----

/** The options of the link group, which leave the graph as it is. */
const LINK_KEYS = ["linkGroup", "linkKey", "linkChannels", "onLink"];

/** Whether two option values are alike: the same, or lists alike. */
function sameOption(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  return (
    Array.isArray(a) &&
    Array.isArray(b) &&
    JSON.stringify(a) === JSON.stringify(b)
  );
}

/** Whether options `b` differ from `a` only in the options of the link group. */
function linkOnly(a: NetworkOptions, b: NetworkOptions): boolean {
  const free = new Set(LINK_KEYS);
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<
    keyof NetworkOptions
  >;
  for (const k of keys) {
    if (free.has(k)) continue;
    if (k === "theme") {
      if (JSON.stringify(a.theme) !== JSON.stringify(b.theme)) return false;
      continue;
    }
    if (!sameOption(a[k], b[k])) return false;
  }
  return true;
}

/**
 * Whether options `b` differ from `a` only in the theme padding and the
 * place of the legend, which move the graph but leave it as it is.
 */
function placementOnly(a: NetworkOptions, b: NetworkOptions): boolean {
  const free = new Set(["theme", "legendPosition", "showLegend", ...LINK_KEYS]);
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<
    keyof NetworkOptions
  >;
  for (const k of keys) {
    if (!free.has(k) && !Object.is(a[k], b[k])) return false;
  }
  const ta = a.theme as Record<string, unknown>;
  const tb = b.theme as Record<string, unknown>;
  for (const k of new Set([...Object.keys(ta), ...Object.keys(tb)])) {
    if (k !== "padding" && !Object.is(ta[k], tb[k])) return false;
  }
  return true;
}

/** A copy of a canvas at the opacity of a fade, for an export. */
function fadedCopy(c: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = c.width;
  out.height = c.height;
  const ctx = out.getContext("2d");
  if (ctx) {
    ctx.globalAlpha = FADED_OPACITY;
    ctx.drawImage(c, 0, 0);
  }
  return out;
}

/**
 * An arrowhead at the end of the edge from `a` to `b` that touches node
 * `b`, for an edge `width` px wide, as sigma's arrow edges have.
 */
function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  a: { x: number; y: number },
  b: { x: number; y: number; size: number },
  width: number,
  colour: string,
): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (!(len > 0)) return;
  const ux = dx / len;
  const uy = dy / len;
  const head = Math.max(6, 2.5 * width);
  const half = Math.max(2.5, width);
  const tipX = b.x - ux * b.size;
  const tipY = b.y - uy * b.size;
  const baseX = tipX - ux * head;
  const baseY = tipY - uy * head;
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(baseX - uy * half, baseY + ux * half);
  ctx.lineTo(baseX + uy * half, baseY - ux * half);
  ctx.closePath();
  ctx.fill();
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function mergeOptions(
  base: NetworkOptions,
  next?: Partial<NetworkOptions>,
): NetworkOptions {
  if (!next) return { ...base };
  return {
    ...base,
    ...next,
    palette: next.palette !== undefined ? next.palette : base.palette,
    theme: { ...base.theme, ...(next.theme ?? {}) },
  };
}
