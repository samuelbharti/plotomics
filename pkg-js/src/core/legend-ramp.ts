/**
 * The colour bar: the legend of a continuous colour scale, laid out and
 * drawn one way for every plot that has one. In a legend at the right the
 * bar stands upright, the high end at the top, with its title above it; in
 * a legend at the top or the bottom it lies flat, the low end at the left,
 * with its title before it, as the categorical legend sets its title.
 */
import { TICK_LENGTH } from "./axis.js";
import { fitText, textWidth } from "./dom.js";
import type { LegendPosition } from "./legend.js";
import { type PlotomicsTheme, textSizes } from "./theme.js";
import { fitDomainTicks, formatTicks } from "./ticks.js";

const SVG_NS = "http://www.w3.org/2000/svg";

/** A labelled value of a colour bar. */
export interface RampTick {
  /** Its place along the bar: 0 at the low end, 1 at the high end. */
  at: number;
  label: string;
}

/** What a plot's tick callback gets, see {@link RampLegendSpec.ticks}. */
export interface RampTickRoom {
  /** The least space between the middles of two labels along the bar, in px. */
  gapPx: number;
  /** The least space between two labels left at the ends of the bar, in px. */
  endGapPx: number;
  /** The widest a label may be, in px, in an upright bar. */
  roomPx: number;
  /** The width of a label in px, at the legend's text size. */
  labelPx: (label: string) => number;
}

/** The labelled values of a colour bar `lengthPx` long. */
export type RampTicks = (lengthPx: number, room: RampTickRoom) => RampTick[];

/** What {@link layoutRampLegend} lays out. */
export interface RampLegendSpec {
  /**
   * "right" stands the bar upright, its title above it; "top" and "bottom"
   * lay it flat, its title before it. "none" lays out nothing.
   */
  position: LegendPosition;
  /** The colour at `t`, from 0, the low end of the scale, to 1, the high end. */
  color: (t: number) => string;
  /** The labelled values for a bar of a length; see {@link linearRampTicks}. */
  ticks: RampTicks;
  /** A title, in semibold in the muted colour. Empty or left out for none. */
  title?: string;
  /** A swatch for missing values after the bar; null or left out for none. */
  missing?: { label: string; color: string } | null;
  /** The widest the legend may be, in px. */
  maxWidth: number;
  /** The tallest the legend may be, in px. */
  maxHeight: number;
  /** The longest the bar may be, in px: 160 upright and 200 flat by default. */
  length?: number;
  theme: Pick<
    PlotomicsTheme,
    "fontFamily" | "fontSize" | "foreground" | "muted" | "axis"
  >;
}

/** A label of a laid-out colour bar, at its baseline. */
export interface RampLegendText {
  text: string;
  x: number;
  y: number;
  anchor: "start" | "middle";
}

/**
 * A colour bar laid out by {@link layoutRampLegend}: its size, for the plot
 * to keep room for, and its parts, in px from the legend's top left
 * corner, for {@link drawRampLegend}. A colour bar with no room is 0 x 0
 * and draws nothing.
 */
export interface RampLegendBox {
  position: LegendPosition;
  width: number;
  height: number;
  /** Whether the bar stands upright, the high end at the top. */
  upright: boolean;
  /** The bar. */
  bar: { x: number; y: number; width: number; height: number };
  title: RampLegendText | null;
  /** Each labelled value: its tick at `along` px from the low end, and its label. */
  ticks: (RampLegendText & { along: number })[];
  /** The swatch for missing values and its label; null for none. */
  missing: {
    x: number;
    y: number;
    size: number;
    color: string;
    label: RampLegendText;
  } | null;
  color: (t: number) => string;
  /** Text size, in px. */
  size: number;
  theme: Pick<PlotomicsTheme, "fontFamily" | "foreground" | "muted" | "axis">;
}

/** Thickness of the bar, in px. */
export const RAMP_THICKNESS = 12;
/** Side of the swatch for missing values, in px. */
const SWATCH = 10;
/** Space between the end of a tick and its label, in px. */
const LABEL_GAP = 3;
/** Space between a flat bar's title and the bar, or the bar and its NA swatch. */
const INLINE_GAP = 10;
/** Stops of the gradient that paints the bar. */
const STOPS = 24;
/** The shortest bar drawn, in px; a legend with less room draws none. */
const MIN_LENGTH = 24;
/** Room a line of text takes above and below its baseline, as a share of its size. */
const ASCENT = 1.08;
const DESCENT = 0.26;

/**
 * Ticks for a linear scale from `lo` to `hi`: round values inside it, as
 * many as the bar holds at the gap asked for, in one unit. When the labels
 * are wider than an upright bar has room for, a coarser step with fewer and
 * shorter labels takes their place. A flat scale has one tick, at the
 * middle.
 */
export function linearRampTicks(lo: number, hi: number): RampTicks {
  return (lengthPx, room) => {
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [];
    let best: RampTick[] = [];
    for (let maxCount = 4; maxCount >= 1; maxCount -= 1) {
      const { ticks, step } = fitDomainTicks(lo, hi, lengthPx, {
        maxCount,
        minGapPx: room.gapPx,
        endGapPx: room.endGapPx,
      });
      const flat = !(step > 0) || hi === lo;
      const labels = formatTicks(ticks, step);
      best = ticks.map((v, i) => ({
        at: flat ? 0.5 : (v - lo) / (hi - lo),
        label: labels[i] ?? "",
      }));
      if (labels.every((s) => room.labelPx(s) <= room.roomPx)) break;
    }
    return best;
  };
}

/**
 * The width of an upright colour bar with these tick labels and title, at
 * the theme's label size: the room to keep for one before the length of
 * its bar, and so its ticks, are known.
 */
export function rampLegendWidth(
  labels: readonly string[],
  title: string,
  theme: Pick<PlotomicsTheme, "fontFamily" | "fontSize">,
): number {
  const size = textSizes(theme).label;
  const labelX = RAMP_THICKNESS + TICK_LENGTH + LABEL_GAP;
  let width = RAMP_THICKNESS;
  const t = title.trim();
  if (t) width = Math.max(width, textWidth(t, size, theme.fontFamily, "600"));
  for (const s of labels) {
    width = Math.max(width, labelX + textWidth(s, size, theme.fontFamily));
  }
  return Math.ceil(width);
}

/** An empty colour bar, which takes no room. */
function noRamp(spec: RampLegendSpec, size: number): RampLegendBox {
  return {
    position: spec.position,
    width: 0,
    height: 0,
    upright: spec.position === "right",
    bar: { x: 0, y: 0, width: 0, height: 0 },
    title: null,
    ticks: [],
    missing: null,
    color: spec.color,
    size,
    theme: spec.theme,
  };
}

/**
 * Lay out a colour bar in the room `spec` gives it, and measure it.
 *
 * Upright, at the right: the title, cut to the width, then the bar, at most
 * `length` px tall and shorter in a shorter room, with a short tick and a
 * label beside it for each labelled value, then the swatch for missing
 * values. Flat, at the top or the bottom: the title, the bar with its
 * labels under it, and the swatch, on one line. Labels wider than the room
 * are cut with an ellipsis; when that leaves two labels alike, the bar
 * keeps its ticks and drops their labels. A room too small for a bar of 24
 * px gives an empty colour bar: 0 x 0.
 *
 * ```ts
 * const box = layoutRampLegend({
 *   position: "right",
 *   color: ramp("viridis"),
 *   ticks: linearRampTicks(lo, hi),
 *   title: "expression",
 *   maxWidth: 120,
 *   maxHeight: plotHeight,
 *   theme,
 * });
 * // keep box.width px right of the plot, then
 * drawRampLegend(svg, box, { x, y, id: "my-plot-bar" });
 * ```
 */
export function layoutRampLegend(spec: RampLegendSpec): RampLegendBox {
  const size = textSizes(spec.theme).label;
  const none = noRamp(spec, size);
  if (spec.position === "none") return none;
  if (!(spec.maxWidth > 0) || !(spec.maxHeight > 0)) return none;
  const family = spec.theme.fontFamily;
  const measure = (s: string, weight = "") =>
    textWidth(s, size, family, weight);
  const asc = Math.ceil(ASCENT * size);
  const desc = Math.ceil(DESCENT * size);
  const rawTitle = (spec.title ?? "").trim();
  const missing = spec.missing ?? null;
  const T = RAMP_THICKNESS;
  const labelX = T + TICK_LENGTH + LABEL_GAP;

  if (spec.position === "right") {
    const title = rawTitle
      ? fitText(rawTitle, spec.maxWidth, size, family, "600")
      : "";
    // A label centred on an end of the bar reaches half a line past it.
    const half = Math.ceil(0.5 * size) + 1;
    const top = title ? asc + desc + half + 2 : half;
    const below = missing ? half + 6 + SWATCH + desc : half;
    const fit = spec.maxHeight - top - below;
    if (fit < MIN_LENGTH) return none;
    const length = Math.max(MIN_LENGTH, Math.min(spec.length ?? 160, fit));
    const room = Math.max(0, spec.maxWidth - labelX);
    const raw = spec.ticks(length, {
      gapPx: 1.6 * size,
      endGapPx: size + 2,
      roomPx: room,
      labelPx: (s) => measure(s),
    });
    const labels = cutLabels(
      raw.map((t) => t.label),
      room,
      size,
      family,
    );
    const ticks = raw.map((t, i) => {
      const along = alongBar(t.at, length);
      return {
        text: labels[i] ?? "",
        x: labelX,
        y: top + length - along + 0.35 * size,
        anchor: "start" as const,
        along,
      };
    });
    let width = T;
    if (title) width = Math.max(width, measure(title, "600"));
    for (const t of ticks) width = Math.max(width, labelX + measure(t.text));
    let missingPart: RampLegendBox["missing"] = null;
    if (missing) {
      const sy = top + length + half + 6;
      const text = fitText(missing.label, room, size, family);
      missingPart = {
        x: 0,
        y: sy,
        size: SWATCH,
        color: missing.color,
        label: {
          text,
          x: labelX,
          y: sy + SWATCH / 2 + 0.35 * size,
          anchor: "start",
        },
      };
      width = Math.max(width, labelX + measure(text));
    }
    return {
      ...none,
      width: Math.ceil(Math.min(width, spec.maxWidth)),
      height: Math.ceil(top + length + below),
      upright: true,
      bar: { x: 0, y: top, width: T, height: length },
      title: title ? { text: title, x: 0, y: asc, anchor: "start" } : null,
      ticks,
      missing: missingPart,
    };
  }

  // Flat: "top" or "bottom". The title and the bar share a line, and the
  // labels go under the bar.
  const height = Math.max(asc, T) + TICK_LENGTH + LABEL_GAP + asc + desc;
  if (height > spec.maxHeight) return none;
  const barY = Math.max(0, Math.ceil(asc - (T / 2 + 0.35 * size)));
  const midY = barY + T / 2 + 0.35 * size;
  const titleText = rawTitle
    ? fitText(
        rawTitle.endsWith(":") ? rawTitle : `${rawTitle}:`,
        spec.maxWidth / 2,
        size,
        family,
        "600",
      )
    : "";
  const titleW = titleText ? measure(titleText, "600") : 0;
  const missingText = missing
    ? fitText(missing.label, spec.maxWidth / 4, size, family)
    : "";
  const missingW = missing ? INLINE_GAP + SWATCH + 4 + measure(missingText) : 0;
  const start = titleText ? titleW + INLINE_GAP : 0;
  const labelY = barY + T + TICK_LENGTH + LABEL_GAP + asc - 0.15 * size;
  // The labels may reach half their width past the ends of the bar: the
  // bar is set in from both sides by that much.
  let overLeft = 0;
  let overRight = 0;
  let length = 0;
  let placed: RampTick[] = [];
  let labels: string[] = [];
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const free = spec.maxWidth - start - missingW - overLeft - overRight;
    length = Math.min(spec.length ?? 200, free);
    if (length < MIN_LENGTH) return none;
    placed = flatTicks(spec.ticks, length, size, measure);
    labels = cutLabels(
      placed.map((t) => t.label),
      Math.max(0, length),
      size,
      family,
    );
    let left = 0;
    let right = 0;
    placed.forEach((t, i) => {
      const half = measure(labels[i] ?? "") / 2;
      const along = alongBar(t.at, length);
      left = Math.max(left, half - along);
      right = Math.max(right, along + half - length);
    });
    const fits = left <= overLeft + 0.5 && right <= overRight + 0.5;
    overLeft = Math.max(overLeft, Math.ceil(left));
    overRight = Math.max(overRight, Math.ceil(right));
    if (fits) break;
  }
  const barX = start + overLeft;
  const ticks = placed.map((t, i) => {
    const along = alongBar(t.at, length);
    return {
      text: labels[i] ?? "",
      x: barX + along,
      y: labelY,
      anchor: "middle" as const,
      along,
    };
  });
  let width = barX + length + overRight;
  let missingPart: RampLegendBox["missing"] = null;
  if (missing) {
    const mx = width + INLINE_GAP;
    missingPart = {
      x: mx,
      y: barY + (T - SWATCH) / 2,
      size: SWATCH,
      color: missing.color,
      label: {
        text: missingText,
        x: mx + SWATCH + 4,
        y: midY,
        anchor: "start",
      },
    };
    width = mx + SWATCH + 4 + measure(missingText);
  }
  return {
    ...none,
    width: Math.ceil(Math.min(width, spec.maxWidth)),
    height: Math.ceil(height),
    upright: false,
    bar: { x: barX, y: barY, width: length, height: T },
    title: titleText
      ? { text: titleText, x: 0, y: midY, anchor: "start" }
      : null,
    ticks,
    missing: missingPart,
  };
}

/**
 * Ticks for a flat bar: the gap between two labels grows with their
 * width, so the bar asks again with a wider gap while its labels would
 * touch.
 */
function flatTicks(
  ticks: RampTicks,
  length: number,
  size: number,
  measure: (s: string) => number,
): RampTick[] {
  let gap = 3 * size;
  let out: RampTick[] = [];
  for (let attempt = 0; attempt < 4; attempt += 1) {
    out = ticks(length, {
      gapPx: gap,
      endGapPx: gap,
      roomPx: Number.POSITIVE_INFINITY,
      labelPx: measure,
    });
    let need = 0;
    const sorted = [...out].sort((a, b) => a.at - b.at);
    for (let i = 1; i < sorted.length; i += 1) {
      const a = sorted[i - 1] as RampTick;
      const b = sorted[i] as RampTick;
      const spread = (b.at - a.at) * length;
      const want = (measure(a.label) + measure(b.label)) / 2 + 8;
      if (spread < want) need = Math.max(need, want);
    }
    if (!need) return out;
    gap = Math.max(gap + 1, need);
  }
  // Still too close: the ends of the bar alone, or its middle.
  if (out.length > 2)
    out = [out[0] as RampTick, out[out.length - 1] as RampTick];
  return out;
}

/** Labels cut to `room` px; all empty when cutting leaves two alike. */
function cutLabels(
  labels: string[],
  room: number,
  size: number,
  family: string,
): string[] {
  const cut = labels.map((s) => fitText(s, room, size, family));
  return new Set(cut).size === cut.length ? cut : cut.map(() => "");
}

function clamp01(t: number): number {
  return Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : 0.5;
}

/**
 * The place of a tick at `t` (0 to 1) along a bar `length` px long, to a
 * hundredth of a px, so two scales whose ends differ in their last digits
 * place their ticks alike.
 */
function alongBar(t: number, length: number): number {
  return Math.round(clamp01(t) * length * 100) / 100;
}

/** How {@link drawRampLegend} places a colour bar. */
export interface RampDrawOptions {
  /** Left edge of the legend, in px in the coordinates of its parent. */
  x: number;
  /** Top edge of the legend, in px in the coordinates of its parent. */
  y: number;
  /** An id for the bar's gradient, unique on the page. */
  id: string;
}

/**
 * Draw a colour bar laid out by {@link layoutRampLegend} into `parent`, an
 * SVG element such as a plot's vector overlay, with its top left corner at
 * `x`, `y`. The bar is a gradient through the scale's colours with a thin
 * outline in the axis colour; the ticks are in the axis colour and their
 * labels in the muted colour, the title in semibold muted text, and the
 * label of the missing swatch in the foreground colour. Each tick label
 * carries a `data-ramp-tick` attribute. Returns the group that holds it.
 */
export function drawRampLegend(
  parent: Element,
  box: RampLegendBox,
  opts: RampDrawOptions,
): SVGGElement {
  const doc = parent.ownerDocument;
  const g = doc.createElementNS(SVG_NS, "g") as SVGGElement;
  g.setAttribute("transform", `translate(${opts.x} ${opts.y})`);
  parent.appendChild(g);
  if (!box.width || !box.height) return g;
  const el = (name: string, attrs: Record<string, string | number>) => {
    const node = doc.createElementNS(SVG_NS, name);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    return node;
  };
  const text = (t: RampLegendText, fill: string, weight = "") => {
    const node = el("text", {
      x: t.x,
      y: t.y,
      fill,
      "text-anchor": t.anchor,
      "font-family": box.theme.fontFamily,
      "font-size": box.size,
    });
    if (weight) node.setAttribute("font-weight", weight);
    node.textContent = t.text;
    return node;
  };
  const grad = el("linearGradient", {
    id: opts.id,
    x1: 0,
    y1: box.upright ? 1 : 0,
    x2: box.upright ? 0 : 1,
    y2: 0,
  });
  for (let i = 0; i <= STOPS; i += 1) {
    const t = i / STOPS;
    grad.appendChild(
      el("stop", {
        offset: `${(t * 100).toFixed(1)}%`,
        "stop-color": box.color(t),
      }),
    );
  }
  const defs = el("defs", {});
  defs.appendChild(grad);
  g.appendChild(defs);
  if (box.title) g.appendChild(text(box.title, box.theme.muted, "600"));
  const { bar } = box;
  g.appendChild(
    el("rect", {
      x: bar.x,
      y: bar.y,
      width: bar.width,
      height: bar.height,
      fill: `url(#${opts.id})`,
      stroke: box.theme.axis,
      "stroke-width": 0.75,
    }),
  );
  for (const t of box.ticks) {
    const mark = box.upright
      ? {
          x: bar.x + bar.width,
          y: bar.y + bar.height - t.along - 0.5,
          width: TICK_LENGTH,
          height: 1,
        }
      : {
          x: bar.x + t.along - 0.5,
          y: bar.y + bar.height,
          width: 1,
          height: TICK_LENGTH,
        };
    g.appendChild(el("rect", { ...mark, fill: box.theme.axis }));
    if (t.text) {
      const label = text(t, box.theme.muted);
      label.setAttribute("data-ramp-tick", "");
      g.appendChild(label);
    }
  }
  if (box.missing) {
    const m = box.missing;
    g.appendChild(
      el("rect", {
        x: m.x,
        y: m.y,
        width: box.upright ? bar.width : m.size,
        height: m.size,
        fill: m.color,
        stroke: box.theme.axis,
        "stroke-width": 0.75,
      }),
    );
    g.appendChild(text(m.label, box.theme.foreground));
  }
  return g;
}
