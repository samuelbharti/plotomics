/**
 * The look of a plot's axes, shared by the plots that draw one: a thin
 * domain line, short ticks pointing out of the plot, tick labels in the
 * muted colour and light gridlines. Also where an axis title turned a
 * quarter turn goes along its axis.
 */

import { fitText, textWidth } from "./dom.js";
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

/** Where {@link placeAxisTitle} puts an axis title, and the text it shows. */
export interface AxisTitlePlace {
  /** The title, whole, or cut with an ellipsis to the room it has. */
  text: string;
  /** The middle of the title along its axis, in px. */
  at: number;
}

/** Space in px between a turned axis title and each end of its room. */
const AXIS_TITLE_GAP = 2;

/**
 * Where an axis title turned a quarter turn goes along its axis, and the
 * text it shows there. `start` and `end` bound its room along the axis: the
 * free stretch of the column the title takes beside the axis, between the
 * nearest things drawn in that column before and after it, such as a
 * subtitle or a legend above the plot and an x title or a table under it.
 *
 * The title is centred on `centre`, the middle of the plot area, when it
 * stays 2 px inside its room there. A longer title
 * moves along the axis as little as keeps it inside, so it takes the room
 * that sits on one side of the plot area only. Only a title longer than
 * the whole room is cut, with an ellipsis, to fit in it.
 * `size` and `fontFamily` measure the text as `textWidth` does.
 */
export function placeAxisTitle(
  text: string,
  centre: number,
  start: number,
  end: number,
  size: number,
  fontFamily: string,
): AxisTitlePlace {
  const lo = start + AXIS_TITLE_GAP;
  const hi = end - AXIS_TITLE_GAP;
  const shown = fitText(text, Math.max(0, hi - lo), size, fontFamily);
  const half = textWidth(shown, size, fontFamily) / 2;
  return {
    text: shown,
    at: Math.min(Math.max(centre, lo + half), Math.max(lo + half, hi - half)),
  };
}
