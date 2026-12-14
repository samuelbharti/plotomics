/**
 * The look of a plot's axes, shared by the plots that draw one: a thin
 * domain line, short ticks pointing out of the plot, tick labels in the
 * muted colour and light gridlines.
 */

import type { PlotomicsTheme } from "./theme.js";

/** The look of an axis, from {@link axisStyle}. */
export interface AxisStyle {
  /** Length of a tick, in px, pointing out of the plot. */
  tickLength: number;
  /** Stroke width of a tick, in px. */
  tickWidth: number;
  /** Space between the end of a tick and its label, in px. */
  tickPadding: number;
  /** Colour of the ticks: the theme's axis colour. */
  tickColor: string;
  /** Stroke width of the domain line, the line along the axis, in px. */
  domainWidth: number;
  /** Colour of the domain line: the theme's axis colour. */
  domainColor: string;
  /** Colour of the tick labels: the theme's muted colour. */
  labelColor: string;
  /** Stroke width of a gridline, in px. */
  gridWidth: number;
  /** Colour of the gridlines: the theme's grid colour. */
  gridColor: string;
  /**
   * Opacity of the gridlines, which makes them lighter than the theme's
   * grid colour: on the default themes #e5e7eb at 0.6 over white reads
   * as #eff1f3, and #1f2937 over the dark background as #171f2b. As an
   * opacity it works for a grid colour given as a CSS custom property too.
   */
  gridOpacity: number;
}

/** Tick length of every axis, in px. */
export const TICK_LENGTH = 4;
/** Opacity of the gridlines; see {@link AxisStyle.gridOpacity}. */
export const GRID_OPACITY = 0.6;

/**
 * The axis look for `theme`: 4 px ticks pointing out of the plot, a 1 px
 * domain line and 1 px ticks in the axis colour, tick labels in the muted
 * colour 3 px past their ticks, and 1 px gridlines in the grid colour at
 * 0.6 opacity.
 *
 * ```ts
 * const ax = axisStyle(theme);
 * line(left, axisY, right, axisY, ax.domainColor, ax.domainWidth);
 * line(x, axisY, x, axisY + ax.tickLength, ax.tickColor, ax.tickWidth);
 * text(x, axisY + ax.tickLength + ax.tickPadding + size, label, ax.labelColor);
 * ```
 */
export function axisStyle(
  theme: Pick<PlotomicsTheme, "axis" | "muted" | "grid">,
): AxisStyle {
  return {
    tickLength: TICK_LENGTH,
    tickWidth: 1,
    tickPadding: 3,
    tickColor: theme.axis,
    domainWidth: 1,
    domainColor: theme.axis,
    labelColor: theme.muted,
    gridWidth: 1,
    gridColor: theme.grid,
    gridOpacity: GRID_OPACITY,
  };
}
