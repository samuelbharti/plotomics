/**
 * The types every plotomics component shares.
 *
 * A component is a factory function: it knows nothing about R, Python,
 * anywidget or htmlwidgets. It takes a DOM element and the first data and
 * options, and returns an instance with a short list of methods.
 *
 * The anywidget and htmlwidgets wrappers turn the data model of their host into
 * these types. The R and Python packages draw with the same components, and
 * neither holds a copy of the drawing code.
 */

/**
 * A numeric or string column. A numeric column is a plain array or a typed
 * array, and components have to accept both. Typed arrays are the fast path of
 * the binary transport, and the JSON wrappers deliver plain arrays.
 */
export type Column = ArrayLike<number> | string[];

/**
 * Columnar dataset. Every component reads this same shape, whichever language
 * produced it. `meta` carries small values that are not columns: labels, level
 * names, thresholds, precomputed layouts and the like.
 */
export interface PlotomicsData {
  columns: Record<string, Column>;
  meta?: Record<string, unknown>;
}

/** Lifecycle handle returned by a component factory. */
export interface PlotomicsInstance<TOptions = Record<string, unknown>> {
  /** Replace the rendered dataset. It has to be cheap to call repeatedly. */
  setData(data: PlotomicsData): void;
  /** Merge in new options and re-render the parts they affect. */
  setOptions(options: Partial<TOptions>): void;
  /** Respond to a new container size, in CSS pixels. */
  resize(width: number, height: number): void;
  /**
   * Export for publication: a standalone SVG string, or null when the component
   * does not support it.
   */
  exportSVG?(): string | null;
  /**
   * Export for publication: the whole widget (marks, axes, labels and legends)
   * as a PNG blob at `scale` times the device resolution, or null when the
   * component does not support it.
   */
  exportPNG?(scale?: number): Promise<Blob | null>;
  /**
   * Release all GPU, DOM and listener resources. Idempotent: a second call does
   * nothing. So does every other method after it, and the exports give null.
   */
  destroy(): void;
}

/**
 * The factory signature. Every component module has to export a factory of this
 * type as `create<Name>`. `TInstance` is the handle it returns, for a component
 * whose handle has methods of its own, such as the `resetView()` of the plots
 * that zoom.
 */
export type PlotomicsFactory<
  TOptions = Record<string, unknown>,
  TInstance extends PlotomicsInstance<TOptions> = PlotomicsInstance<TOptions>,
> = (
  el: HTMLElement,
  initial: { data?: PlotomicsData; options?: Partial<TOptions> },
) => TInstance;
