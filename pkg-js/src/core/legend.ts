/**
 * Fitting a vertical legend into the room a plot leaves for it: which
 * entries get a row, and whether a narrow gutter still shows the labels.
 */
import { fitText, textWidth } from "./dom.js";
import { type PlotomicsTheme, textSizes } from "./theme.js";

const SVG_NS = "http://www.w3.org/2000/svg";

/** The rows of a vertical legend that fit, from {@link fitLegend}. */
export interface LegendFit {
  /** How many entries get a row, from the first. */
  shown: number;
  /** Entries left out, counted on a "+N more" row; 0 for no such row. */
  more: number;
  /** Whether the NA entry gets the last row. */
  missing: boolean;
}

/**
 * Fit a legend of `n` entries, and an NA entry when `missing`, into `rows`
 * rows, listing at most `max` entries. Entries past the room go into a
 * "+N more" row, and the NA entry takes the last row. When even one entry,
 * the "+N more" row and the NA entry do not fit, the NA entry is left out
 * first; a legend that cannot show one entry and the "+N more" row shows
 * nothing.
 */
export function fitLegend(
  n: number,
  missing: boolean,
  rows: number,
  max = Number.POSITIVE_INFINITY,
): LegendFit {
  const none: LegendFit = { shown: 0, more: 0, missing: false };
  if (rows < 1) return none;
  if (n <= max && n + (missing ? 1 : 0) <= rows) {
    return { shown: n, more: 0, missing };
  }
  for (const na of missing ? [true, false] : [false]) {
    const room = rows - (na ? 1 : 0);
    if (n <= max && n <= room) return { shown: n, more: 0, missing: na };
    const cap = Math.min(max, room - 1);
    if (cap >= 1) return { shown: cap, more: n - cap, missing: na };
  }
  return none;
}

/** Characters a cut legend label keeps, at the least, before its ellipsis. */
const MIN_CHARS = 3;

/**
 * Whether `room` px shows every label readably: whole, or cut with an
 * ellipsis after its first three characters at the least. When it does
 * not, a plot leaves its legend out and keeps the width.
 */
export function legendLabelsFit(
  labels: readonly string[],
  room: number,
  size: number,
  fontFamily: string,
): boolean {
  return labels.every((label) => {
    const least =
      label.length <= MIN_CHARS
        ? label
        : `${label.slice(0, MIN_CHARS).trimEnd()}\u2026`;
    return textWidth(least, size, fontFamily) <= room;
  });
}

/**
 * Every label a legend of `labels`, and of an NA entry when `missing`, can
 * show at some height: the first `max` labels, the widest "+N more" row and
 * "NA". A plot that checks these with {@link legendLabelsFit}, not the rows
 * of its present height, does not lose its legend as it grows taller.
 */
export function legendCandidates(
  labels: readonly string[],
  missing: boolean,
  max = Number.POSITIVE_INFINITY,
): string[] {
  const out = labels.slice(0, max);
  if (labels.length >= 2) out.push(`+${labels.length - 1} more`);
  if (missing) out.push("NA");
  return out;
}

// ---------------------------------------------------------------------------
// The shared legend renderer
// ---------------------------------------------------------------------------

/** Where a legend goes beside its plot; "none" draws no legend. */
export type LegendPosition = "right" | "top" | "bottom" | "none";

/**
 * The shape of a legend swatch: a circle for points, a square for areas
 * and a short line for curves.
 */
export type LegendShape = "circle" | "square" | "line";

/** One entry of a categorical legend. */
export interface LegendItem {
  /** What the hover and click callbacks get for this entry, such as its group. */
  key: string;
  /** The text shown. */
  label: string;
  /** The colour of the swatch. */
  color: string;
  /** The swatch shape; the legend's shape when left out. */
  shape?: LegendShape;
}

/** What {@link layoutLegend} lays out. */
export interface LegendSpec {
  items: readonly LegendItem[];
  /**
   * "right" lists the entries one under the other, with the title above
   * them. "top" and "bottom" set them on rows, wrapped at `maxWidth`, with
   * the title first on the first row and a colon after it, as in
   * "Group: ● A ● B". "none" lays out nothing.
   */
  position: LegendPosition;
  /** A title, in semibold in the muted colour. Empty or left out for none. */
  title?: string;
  /** The swatch shape of entries that do not set one; "square" by default. */
  shape?: LegendShape;
  /** The stroke width of a "line" swatch, in px; 2 by default, 1 to 4. */
  lineWidth?: number;
  /** The entry for missing values, listed last; null or left out for none. */
  missing?: LegendItem | null;
  /** The most entries listed; the rest are counted in a "+N more" entry. */
  max?: number;
  /** The widest the legend may be, in px. */
  maxWidth: number;
  /** The tallest the legend may be, in px. */
  maxHeight: number;
  theme: Pick<
    PlotomicsTheme,
    "fontFamily" | "fontSize" | "foreground" | "muted"
  >;
}

/** One part of a laid-out legend. */
export interface LegendEntry {
  /** A title, a listed entry, the entry for missing values, or "+N more". */
  kind: "title" | "item" | "missing" | "more";
  /** The key of an item or of the missing entry; null for the others. */
  key: string | null;
  /** The text, cut to fit. */
  text: string;
  /** Left edge, in px from the left of the legend. */
  x: number;
  /** Baseline of the text, in px from the top of the legend. */
  y: number;
  /** Width in px the entry takes, swatch included. */
  width: number;
  /** Swatch colour; null for a title or "+N more". */
  color: string | null;
  shape: LegendShape;
}

/**
 * A legend laid out by {@link layoutLegend}: its size, for the plot to keep
 * room for, and its parts, for {@link drawLegend}. A legend with no room
 * for one entry is 0 x 0 and draws nothing.
 */
export interface LegendBox {
  position: LegendPosition;
  width: number;
  height: number;
  entries: LegendEntry[];
  /** How many items are listed, from the first. */
  shown: number;
  /** Items counted in the "+N more" entry; 0 for none. */
  more: number;
  /** Text size of the entries, in px. */
  size: number;
  lineWidth: number;
  theme: Pick<PlotomicsTheme, "fontFamily" | "foreground" | "muted">;
}

/** Diameter of a circle and side of a square swatch, in px. */
const SWATCH = 8;
/** Length of a line swatch, in px. */
const LINE_SWATCH = 14;
/** Space between a swatch and its text, in px. */
const SWATCH_GAP = 5;
/** Space between two entries on a row, in px. */
const ENTRY_GAP = 12;
/** Space between an inline title and the first entry, in px. */
const INLINE_TITLE_GAP = 6;
/** Room a line of text takes above and below its baseline, as a share of its size. */
const ASCENT = 1.08;
const DESCENT = 0.26;

/** Opacity of the entries and the marks of the groups that are not emphasized. */
export const FADED_OPACITY = 0.25;

const swatchWidth = (shape: LegendShape) =>
  shape === "line" ? LINE_SWATCH : SWATCH;

/** An empty legend, which takes no room. */
function noLegend(
  spec: LegendSpec,
  size: number,
  lineWidth: number,
): LegendBox {
  return {
    position: spec.position,
    width: 0,
    height: 0,
    entries: [],
    shown: 0,
    more: 0,
    size,
    lineWidth,
    theme: spec.theme,
  };
}

/**
 * Whether a legend laid out from `spec` cuts the name of an item, or of
 * the missing entry, with an ellipsis. A plot can then give a legend at
 * the right more of its width.
 */
export function legendCutsNames(box: LegendBox, spec: LegendSpec): boolean {
  const names = new Map<string, string>();
  for (const it of spec.items) names.set(it.key, it.label);
  if (spec.missing) names.set(spec.missing.key, spec.missing.label);
  return box.entries.some(
    (e) =>
      (e.kind === "item" || e.kind === "missing") &&
      e.key !== null &&
      e.text !== names.get(e.key),
  );
}

/**
 * Lay out a categorical legend in the room `spec` gives it, and measure it.
 *
 * Entries past `max`, or past the room, are counted in a "+N more" entry,
 * and the entry for missing values comes last, as {@link fitLegend} fits
 * them: when there is not room for one entry, "+N more" and the missing
 * entry, the missing entry is left out first. A label wider than the room
 * is cut with an ellipsis. A legend that cannot show one entry and the
 * "+N more" entry, or whose labels the width cannot show readably (see
 * {@link legendLabelsFit}), is empty: 0 x 0.
 *
 * ```ts
 * const box = layoutLegend({
 *   items: groups.map((g, i) => ({ key: g, label: g, color: colours[i] })),
 *   position: "top",
 *   title: "Stage",
 *   shape: "line",
 *   maxWidth: plotWidth,
 *   maxHeight: 0.2 * height,
 *   theme,
 * });
 * // keep box.height px above the plot, then drawLegend(svg, box, { x, y })
 * ```
 */
export function layoutLegend(spec: LegendSpec): LegendBox {
  const size = textSizes(spec.theme).label;
  const lineWidth = Math.min(4, Math.max(1, spec.lineWidth ?? 2));
  const none = noLegend(spec, size, lineWidth);
  const items = spec.items;
  const missing = spec.missing ?? null;
  if (spec.position === "none" || (!items.length && !missing)) return none;
  if (!(spec.maxWidth > 0) || !(spec.maxHeight > 0)) return none;
  const family = spec.theme.fontFamily;
  const shapeOf = (it: LegendItem) => it.shape ?? spec.shape ?? "square";
  const label = (s: string) => textWidth(s, size, family);
  const max = spec.max ?? Number.POSITIVE_INFINITY;
  const n = items.length;
  const asc = Math.ceil(ASCENT * size);
  const desc = Math.ceil(DESCENT * size);

  // Every label has to show readably in the room left of its swatch.
  const widest = Math.max(
    ...[...items, ...(missing ? [missing] : [])].map((it) =>
      swatchWidth(shapeOf(it)),
    ),
  );
  const textRoom = spec.maxWidth - widest - SWATCH_GAP;
  const candidates = legendCandidates(
    items.map((it) => it.label),
    false,
    max,
  );
  if (missing) candidates.push(missing.label);
  if (!legendLabelsFit(candidates, textRoom, size, family)) return none;

  const entryOf = (
    it: LegendItem,
    kind: "item" | "missing",
  ): Omit<LegendEntry, "x" | "y"> => {
    const shape = shapeOf(it);
    const room = spec.maxWidth - swatchWidth(shape) - SWATCH_GAP;
    const text = fitText(it.label, room, size, family);
    return {
      kind,
      key: it.key,
      text,
      width: swatchWidth(shape) + SWATCH_GAP + label(text),
      color: it.color,
      shape,
    };
  };
  const moreOf = (count: number): Omit<LegendEntry, "x" | "y"> => {
    const text = fitText(`+${count} more`, spec.maxWidth, size, family);
    return {
      kind: "more",
      key: null,
      text,
      width: label(text),
      color: null,
      shape: "square",
    };
  };
  const rawTitle = (spec.title ?? "").trim();

  if (spec.position === "right") {
    const step = Math.round(size + 6);
    const title = rawTitle
      ? fitText(rawTitle, spec.maxWidth, size, family, "600")
      : "";
    const titleRows = title ? 1 : 0;
    const free = spec.maxHeight - asc - desc;
    const rows = free >= 0 ? Math.floor(free / step) + 1 - titleRows : 0;
    const fit = fitLegend(n, Boolean(missing), rows, max);
    if (fit.shown === 0 && !(fit.missing && n === 0)) return none;
    const parts: Omit<LegendEntry, "x" | "y">[] = items
      .slice(0, fit.shown)
      .map((it) => entryOf(it, "item"));
    if (fit.more > 0) parts.push(moreOf(fit.more));
    if (fit.missing && missing) parts.push(entryOf(missing, "missing"));
    const entries: LegendEntry[] = [];
    let width = 0;
    if (title) {
      const w = textWidth(title, size, family, "600");
      entries.push({
        kind: "title",
        key: null,
        text: title,
        x: 0,
        y: asc,
        width: w,
        color: null,
        shape: "square",
      });
      width = w;
    }
    parts.forEach((p, k) => {
      entries.push({ ...p, x: 0, y: asc + (titleRows + k) * step });
      width = Math.max(width, p.width);
    });
    return {
      ...none,
      width: Math.ceil(Math.min(width, spec.maxWidth)),
      height: asc + (titleRows + parts.length - 1) * step + desc,
      entries,
      shown: fit.shown,
      more: fit.more,
    };
  }

  // Rows: "top" or "bottom".
  const step = Math.round(size + 4);
  const free = spec.maxHeight - asc - desc;
  const maxRows = free >= 0 ? Math.floor(free / step) + 1 : 0;
  if (maxRows < 1) return none;
  const titleText = rawTitle
    ? fitText(
        rawTitle.endsWith(":") ? rawTitle : `${rawTitle}:`,
        spec.maxWidth,
        size,
        family,
        "600",
      )
    : "";
  const titlePart: Omit<LegendEntry, "x" | "y"> | null = titleText
    ? {
        kind: "title",
        key: null,
        text: titleText,
        width: textWidth(titleText, size, family, "600"),
        color: null,
        shape: "square",
      }
    : null;
  const itemParts = items.map((it) => entryOf(it, "item"));
  const missingPart = missing ? entryOf(missing, "missing") : null;

  /** The parts placed on rows in order; null when they need more than maxRows. */
  const flow = (parts: Omit<LegendEntry, "x" | "y">[]) => {
    const out: LegendEntry[] = [];
    let x = 0;
    let row = 0;
    let width = 0;
    for (const p of parts) {
      const w = Math.min(p.width, spec.maxWidth);
      if (x > 0 && x + w > spec.maxWidth) {
        row += 1;
        x = 0;
      }
      if (row >= maxRows) return null;
      out.push({ ...p, width: w, x, y: asc + row * step });
      width = Math.max(width, x + w);
      x += w + (p.kind === "title" ? INLINE_TITLE_GAP : ENTRY_GAP);
    }
    return { entries: out, rows: row + 1, width };
  };
  const head = titlePart ? [titlePart] : [];
  for (const withMissing of missingPart ? [true, false] : [false]) {
    const tail = withMissing && missingPart ? [missingPart] : [];
    const all = n <= max ? flow([...head, ...itemParts, ...tail]) : null;
    let placed = all;
    let shown = n;
    if (!placed) {
      for (shown = Math.min(max, n - 1); shown >= 1; shown -= 1) {
        placed = flow([
          ...head,
          ...itemParts.slice(0, shown),
          moreOf(n - shown),
          ...tail,
        ]);
        if (placed) break;
      }
    }
    if (n === 0 && !placed) continue;
    if (placed && (shown >= 1 || n === 0)) {
      return {
        ...none,
        width: Math.ceil(placed.width),
        height: asc + (placed.rows - 1) * step + desc,
        entries: placed.entries,
        shown: n === 0 ? 0 : shown,
        more: n - shown,
      };
    }
  }
  return none;
}

/** The marker of a legend entry in the DOM; see {@link fromLegend}. */
const KEY_ATTR = "data-legend-key";

/** How {@link drawLegend} places a legend and reports pointer events. */
export interface LegendDrawOptions {
  /** Left edge of the legend, in px in the coordinates of its parent. */
  x: number;
  /** Top edge of the legend, in px in the coordinates of its parent. */
  y: number;
  /**
   * The key of the entry to emphasize: the other entries fade to
   * {@link FADED_OPACITY}. Null or left out for none.
   */
  active?: string | null;
  /** The pointer came onto an entry (its key), or left it (null). */
  onHover?: (key: string | null) => void;
  /** An entry was clicked. */
  onClick?: (key: string) => void;
}

/** A drawn legend. */
export interface LegendHandle {
  /** The group that holds the legend. */
  readonly element: SVGGElement;
  /** Emphasize the entry of `key`, fading the others; null for none. */
  setActive(key: string | null): void;
}

/**
 * Draw a legend laid out by {@link layoutLegend} into `parent`, an SVG
 * element such as a plot's vector overlay, with its top left corner at
 * `x`, `y`. It has no box: swatches and text only. The text is in the
 * theme's foreground colour, the title and "+N more" in its muted colour.
 *
 * With `onHover` or `onClick`, each entry with a key takes pointer events,
 * also in an overlay that does not, and reports its key, so a plot can
 * fade the other groups (see {@link createEmphasis}). A plot that clears
 * its emphasis on a click elsewhere checks {@link fromLegend} first.
 */
export function drawLegend(
  parent: Element,
  box: LegendBox,
  opts: LegendDrawOptions,
): LegendHandle {
  const doc = parent.ownerDocument;
  const g = doc.createElementNS(SVG_NS, "g") as SVGGElement;
  g.setAttribute("transform", `translate(${opts.x} ${opts.y})`);
  const interactive = Boolean(opts.onHover || opts.onClick);
  const keyed: SVGGElement[] = [];
  const mid = (y: number) => y - 0.35 * box.size;
  const text = (x: number, y: number, s: string, fill: string) => {
    const t = doc.createElementNS(SVG_NS, "text");
    t.setAttribute("x", String(x));
    t.setAttribute("y", String(y));
    t.setAttribute("fill", fill);
    t.setAttribute("text-anchor", "start");
    t.setAttribute("font-family", box.theme.fontFamily);
    t.setAttribute("font-size", String(box.size));
    t.textContent = s;
    return t;
  };
  for (const e of box.entries) {
    if (e.kind === "title") {
      const t = text(e.x, e.y, e.text, box.theme.muted);
      t.setAttribute("font-weight", "600");
      g.appendChild(t);
      continue;
    }
    if (e.kind === "more") {
      g.appendChild(text(e.x, e.y, e.text, box.theme.muted));
      continue;
    }
    const item = doc.createElementNS(SVG_NS, "g") as SVGGElement;
    item.setAttribute(KEY_ATTR, e.key ?? "");
    const colour = e.color ?? box.theme.foreground;
    const cy = mid(e.y);
    let swatch: SVGElement;
    if (e.shape === "circle") {
      swatch = doc.createElementNS(SVG_NS, "circle");
      swatch.setAttribute("cx", String(e.x + SWATCH / 2));
      swatch.setAttribute("cy", String(cy));
      swatch.setAttribute("r", String(SWATCH / 2));
      swatch.setAttribute("fill", colour);
    } else if (e.shape === "line") {
      swatch = doc.createElementNS(SVG_NS, "line");
      swatch.setAttribute("x1", String(e.x + box.lineWidth / 2));
      swatch.setAttribute("x2", String(e.x + LINE_SWATCH - box.lineWidth / 2));
      swatch.setAttribute("y1", String(cy));
      swatch.setAttribute("y2", String(cy));
      swatch.setAttribute("stroke", colour);
      swatch.setAttribute("stroke-width", String(box.lineWidth));
      swatch.setAttribute("stroke-linecap", "round");
    } else {
      swatch = doc.createElementNS(SVG_NS, "rect");
      swatch.setAttribute("x", String(e.x));
      swatch.setAttribute("y", String(cy - SWATCH / 2));
      swatch.setAttribute("width", String(SWATCH));
      swatch.setAttribute("height", String(SWATCH));
      swatch.setAttribute("rx", "1");
      swatch.setAttribute("fill", colour);
    }
    item.appendChild(swatch);
    item.appendChild(
      text(
        e.x + swatchWidth(e.shape) + SWATCH_GAP,
        e.y,
        e.text,
        box.theme.foreground,
      ),
    );
    if (interactive && e.key !== null) {
      const key = e.key;
      // A target over the whole entry, which takes the pointer even in an
      // overlay that lets it through.
      const hit = doc.createElementNS(SVG_NS, "rect");
      hit.setAttribute("x", String(e.x - 2));
      hit.setAttribute("y", String(e.y - Math.ceil(ASCENT * box.size)));
      hit.setAttribute("width", String(e.width + 4));
      hit.setAttribute(
        "height",
        String(Math.ceil((ASCENT + DESCENT) * box.size)),
      );
      hit.setAttribute("fill", "none");
      hit.setAttribute("pointer-events", "all");
      hit.style.cursor = "pointer";
      item.appendChild(hit);
      item.addEventListener("mouseenter", () => opts.onHover?.(key));
      item.addEventListener("mouseleave", () => opts.onHover?.(null));
      item.addEventListener("click", () => opts.onClick?.(key));
    }
    keyed.push(item);
    g.appendChild(item);
  }
  const setActive = (key: string | null) => {
    for (const item of keyed) {
      if (key === null || item.getAttribute(KEY_ATTR) === key) {
        item.removeAttribute("opacity");
      } else {
        item.setAttribute("opacity", String(FADED_OPACITY));
      }
    }
  };
  setActive(opts.active ?? null);
  parent.appendChild(g);
  return { element: g, setActive };
}

/**
 * Whether a pointer event came from an entry of a legend drawn by
 * {@link drawLegend}. A plot that clears its emphasis on a click on empty
 * space leaves such a click to the legend.
 */
export function fromLegend(event: Event): boolean {
  const target = event.target as Element | null;
  return Boolean(target?.closest?.(`[${KEY_ATTR}]`));
}

/** The emphasis of one group of a plot, from {@link createEmphasis}. */
export interface Emphasis {
  /** The key emphasized: the one pinned, else the one hovered; null for none. */
  readonly active: string | null;
  /** The key pinned by a click; null for none. */
  readonly pinned: string | null;
  /** The pointer is over the group of `key`, or over none (null). */
  hover(key: string | null): void;
  /**
   * A click on the group of `key`: pins it, and a second click on it, or a
   * click on no group (null), clears the pin.
   */
  click(key: string | null): void;
  /** Clear the hover and the pin. */
  clear(): void;
}

/**
 * The hover and click emphasis a plot shares with its legend: hovering a
 * group, in the legend or on the plot, emphasizes it, and the plot fades
 * the others; a click pins it, and a second click on it, or a click on
 * empty space, clears the pin. `onChange` gets the key emphasized each
 * time it changes, null for none.
 *
 * ```ts
 * const emphasis = createEmphasis(() => render());
 * drawLegend(svg, box, {
 *   x, y,
 *   active: emphasis.active,
 *   onHover: (key) => emphasis.hover(key),
 *   onClick: (key) => emphasis.click(key),
 * });
 * ```
 */
export function createEmphasis(
  onChange: (active: string | null) => void,
): Emphasis {
  let hovered: string | null = null;
  let pinned: string | null = null;
  let last: string | null = null;
  const report = () => {
    const now = pinned ?? hovered;
    if (now === last) return;
    last = now;
    onChange(now);
  };
  return {
    get active() {
      return pinned ?? hovered;
    },
    get pinned() {
      return pinned;
    },
    hover(key) {
      hovered = key;
      report();
    },
    click(key) {
      pinned = key === null || key === pinned ? null : key;
      report();
    },
    clear() {
      hovered = null;
      pinned = null;
      report();
    },
  };
}
