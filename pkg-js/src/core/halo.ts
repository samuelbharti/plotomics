/**
 * A halo for a label drawn over data: a stroke in the background colour
 * under the letters, so the label stays readable over points, lines and
 * cells.
 */

/** Stroke width of a label halo, in px. */
export const HALO_WIDTH = 3;

/**
 * Give an SVG text a halo in `background`, the plot's background colour:
 * a stroke `width` px wide (3 by default), with round joins and caps, drawn
 * under the fill (`paint-order: stroke`), so it widens the letters' outline
 * into the background without thinning them. Returns `text`.
 *
 * The halo is set as attributes, so it shows on screen and in the PNG and
 * SVG exports. A background given as a CSS custom property, such as
 * "var(--bg)", takes the value it has on the plot's element, on screen and
 * in the exports, which write the colour itself. A background that paints
 * nothing, such as "none", gives no halo. An SVG editor that does not know
 * `paint-order` draws the stroke over the letters.
 *
 * ```ts
 * const label = text(x, y, "TP53");
 * addHalo(label, theme.background);
 * ```
 */
export function addHalo<T extends Element>(
  text: T,
  background: string,
  width = HALO_WIDTH,
): T {
  text.setAttribute("stroke", background);
  text.setAttribute("stroke-width", String(width));
  text.setAttribute("stroke-linejoin", "round");
  text.setAttribute("stroke-linecap", "round");
  text.setAttribute("paint-order", "stroke");
  return text;
}
