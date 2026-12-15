/**
 * The main entry. It exports every component factory with its options type,
 * and the helpers that wrap a factory for anywidget and htmlwidgets.
 *
 * @module plotomics
 */

// Programmatic entry for direct npm/bundler consumers (e.g. custom dashboards).
// Re-export each component factory + its options type here. Keep entries sorted
// so parallel PRs append cleanly.

export { makeAnywidget, type AnyModel } from "./anywidget.js";
export { registerComponent, type AnyFactory } from "./umd.js";
export { decodeModelData } from "./decode-model.js";
// Lets a plot made in plain JavaScript follow the size of its element.
export { autoResize } from "../core/dom.js";
// Links plots so a selection, hover or view in one shows in the others.
export {
  linkPlots,
  type LinkChannel,
  type LinkedPlots,
} from "../core/link.js";

export {
  createClustermap,
  defaultClustermapOptions,
  type ClustermapAnnotation,
  type ClustermapInstance,
  type ClustermapOptions,
  type ClustermapSplit,
  type Linkage,
  type Metric,
} from "../components/clustermap.js";

export {
  createEmbedding,
  defaultEmbeddingOptions,
  type EmbeddingOptions,
  type EmbeddingColorMode,
  type EmbeddingInstance,
} from "../components/embedding.js";

export {
  createFishplot,
  defaultFishplotOptions,
  type FishplotOptions,
  type FishShape,
} from "../components/fishplot.js";

export {
  type ChromSizes,
  createGenome,
  defaultGenomeOptions,
  type GenomeColorBy,
  type GenomeInstance,
  type GenomeKind,
  type GenomeOptions,
  type GenomeRefLine,
} from "../components/genome.js";

export {
  createHeatmap,
  defaultHeatmapOptions,
  type HeatmapOptions,
  type HeatmapInstance,
} from "../components/heatmap.js";

export {
  createHic,
  defaultHicOptions,
  type HicOptions,
  type HicColormap,
  type HicTransform,
  type HicInstance,
} from "../components/hic.js";

export {
  createIgv,
  defaultIgvOptions,
  type IgvOptions,
} from "../components/igv.js";

export {
  createLollipop,
  defaultLollipopOptions,
  DOMAIN_PALETTE,
  type LollipopInstance,
  type LollipopBox,
  type LollipopMarks,
  type LollipopOptions,
  type LollipopDomain,
  type LollipopPtm,
} from "../components/lollipop.js";

export {
  createDotplot,
  defaultDotplotOptions,
  type DotplotOptions,
  type DotplotLayout,
} from "../components/dotplot.js";

export {
  type BandStain,
  createKaryotype,
  type Cytobands,
  defaultKaryotypeOptions,
  type KaryotypeOptions,
} from "../components/karyotype.js";

export {
  createKm,
  defaultKmOptions,
  type KmOptions,
  type KmCorner,
  type KmLayout,
  type KmLegendPlace,
} from "../components/km.js";

export {
  createNetwork,
  defaultNetworkOptions,
  nodeSizeScale,
  type NetworkOptions,
  type NetworkLayout,
  type NetworkInstance,
  type NetworkSizeKey,
} from "../components/network.js";

export {
  createOncoplot,
  defaultOncoplotOptions,
  type OncoplotOptions,
  type OncoplotAnnotation,
} from "../components/oncoplot.js";

export {
  createProfile,
  defaultProfileOptions,
  type ProfileOptions,
  type GroupRun,
} from "../components/profile.js";

export {
  createSpatial,
  defaultSpatialOptions,
  type SpatialOptions,
  type SpatialColorMode,
  type FitTransform,
  type SpatialInstance,
} from "../components/spatial.js";

export {
  createStack,
  defaultStackOptions,
  type StackDirection,
  type StackEntry,
  type StackInstance,
  type StackOptions,
  type StackSpec,
  type StackablePlot,
  type PlotArea,
  type AxisView,
  type LeafOrder,
} from "../core/stack.js";

export {
  createTrack,
  defaultTrackOptions,
  type TrackOptions,
  type TrackInstance,
  type TrackType,
  type TrackOrientation,
} from "../components/track.js";

export {
  createTreemap,
  defaultTreemapOptions,
  type TreemapOptions,
} from "../components/treemap.js";

export {
  createUpset,
  defaultUpsetOptions,
  type UpsetOptions,
  type UpsetLayout,
  type UpsetColorBy,
  type UpsetHighlight,
} from "../components/upset.js";

export {
  createViolin,
  defaultViolinOptions,
  type ViolinOptions,
  type ViolinLayout,
} from "../components/violin.js";

export {
  createVolcano,
  defaultVolcanoOptions,
  type VolcanoOptions,
  type VolcanoInstance,
} from "../components/volcano.js";
