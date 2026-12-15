/**
 * The shared core: the component types, themes, colour ramps, the binary
 * column transport, and the export and DOM helpers.
 *
 * @module plotomics/core
 */

export type {
  Column,
  PlotomicsData,
  PlotomicsInstance,
  PlotomicsFactory,
} from "./types.js";

export {
  type PlotomicsTheme,
  defaultTheme,
  darkTheme,
  resolveTheme,
  OKABE_ITO,
  TOL_BRIGHT,
  TOL_MUTED,
  TABLEAU_10,
  type PaletteName,
  PALETTES,
  namedPalette,
  type TextSizes,
  textSizes,
  PALETTE_20,
  PALETTE_28,
  PALETTE_100,
  MISSING_GREY,
  type PlotPadding,
  DEFAULT_PADDING,
  DEFAULT_FONT_SIZE,
  themePadding,
} from "./theme.js";

export {
  type RGB,
  type RampName,
  viridis,
  rdbu,
  ramp,
  RAMPS,
  isDivergingRamp,
  matrixRamp,
  rgbToHex,
  categoricalColors,
  categoricalScale,
  sampleRamp,
  ltc,
  ltcdiv,
  colorDomain,
} from "./color.js";

export {
  type Blocks,
  evenBlocks,
  alignedBlocks,
  poolBlocks,
  poolMean,
} from "./pool.js";

export {
  type Dtype,
  type ColumnSpec,
  type BufferSchema,
  type TypedArray,
  decodeColumns,
} from "./transport.js";

export {
  type CompositeOptions,
  type PNGLayer,
  serializeSVG,
  canvasToPNG,
  canvasToSVGImage,
  compositePNG,
  downloadBlob,
  padSVG,
} from "./export.js";

export {
  type Tooltip,
  type PlotBox,
  clearElement,
  createTooltip,
  createPlotBox,
  measure,
  autoResize,
  releaseContainer,
  textWidth,
  fitText,
  dpr,
} from "./dom.js";

export {
  type LegendFit,
  fitLegend,
  legendCandidates,
  legendLabelsFit,
  type LegendPosition,
  type LegendShape,
  type LegendItem,
  type LegendSpec,
  type LegendEntry,
  type LegendBox,
  type LegendDrawOptions,
  type LegendHandle,
  type Emphasis,
  FADED_OPACITY,
  layoutLegend,
  legendCutsNames,
  drawLegend,
  fromLegend,
  createEmphasis,
} from "./legend.js";

export {
  type ScatterplotView,
  type DomainScale,
  toNdc,
  baseDomains,
  fitView,
  resizeView,
  isStartView,
  type ViewMatrix,
  START_VIEW,
  frameView,
  atView,
  boundView,
  type CameraBounds,
  boundCamera,
  holdCamera,
  type RenderLoop,
  createRenderLoop,
  afterQuiet,
} from "./scatter.js";

export {
  MIN_VIEW_SHARE,
  type ViewArea,
  type ResetButton,
  resetButtonSize,
  resetButtonBox,
  createResetButton,
} from "./view.js";

export {
  stepDecimals,
  zeroTicks,
  fitZeroTicks,
  domainTicks,
  fitDomainTicks,
  isFlatRange,
  spaceTicks,
  formatTick,
  formatTicks,
  formatValue,
  tickUnit,
  type TickUnit,
  snapRatio,
  rangeTicks,
} from "./ticks.js";

export {
  type LinkChannel,
  type LinkView,
  type LinkEvent,
  type LinkMessage,
  type LinkPort,
  type LinkablePlot,
  type LinkedPlots,
  type LinkKeys,
  type LinkShape,
  type LinkLayer,
  LINK_CHANNELS,
  DEFAULT_LINK_CHANNELS,
  LINK_FADE,
  linkChannels,
  createLinkPort,
  isLinkMessage,
  deliverLink,
  linkPlots,
  linkKeys,
  linkKeyColumn,
  sameKeys,
  sameView,
  createLinkLayer,
} from "./link.js";

export {
  type TitleOptions,
  type TitleTexts,
  type TitleLine,
  type TitleLayout,
  type TitleSource,
  wrapText,
  layoutTitles,
  withTitles,
} from "./titles.js";

export { HALO_WIDTH, addHalo } from "./halo.js";

export {
  type AxisStyle,
  TICK_LENGTH,
  GRID_OPACITY,
  axisStyle,
} from "./axis.js";

export {
  TRANSITION_MS,
  type Tweenable,
  type Transition,
  type TransitionOptions,
  easeCubicInOut,
  prefersReducedMotion,
  tween,
  animate,
} from "./transition.js";

export {
  type DataLegendPosition,
  DATA_LABEL_MIN_SHARE,
  type GroupCentre,
  groupCentres,
  type DataLabel,
  type PlacedLabel,
  type LabelArea,
  placeDataLabels,
  type DataLabelHandle,
  drawDataLabels,
} from "./legend-data.js";

export { onlyPaddingChanged } from "./padding-change.js";

export {
  classKey,
  colorDistance,
  defaultClassColors,
  fixedClassColor,
  spareClassColors,
} from "./class-colors.js";

export {
  type RampTick,
  type RampTickRoom,
  type RampTicks,
  type RampLegendSpec,
  type RampLegendText,
  type RampLegendBox,
  type RampDrawOptions,
  RAMP_THICKNESS,
  linearRampTicks,
  layoutRampLegend,
  drawRampLegend,
  rampLegendWidth,
} from "./legend-ramp.js";

export {
  type StackDirection,
  type PlotArea,
  type AxisView,
  type LeafOrder,
  type StackLegend,
  type StackablePlot,
  type StackEntry,
  type StackOptions,
  type StackSpec,
  type StackInstance,
  type AlignSide,
  defaultStackOptions,
  isRange,
  stackLengths,
  alignPadding,
  unionRange,
  sameRange,
  covers,
  fitRange,
  rangeShare,
  shareRange,
  onlyDomain,
  mergeLegends,
  createStack,
} from "./stack.js";
