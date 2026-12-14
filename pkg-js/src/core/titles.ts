/**
 * A title, a subtitle and a caption for every plot.
 *
 * {@link withTitles} wraps a component factory. The plot itself does not
 * change: the titles take room through the theme padding, which every plot
 * already keeps clear and fills with its background, and they are drawn in
 * an SVG layer of their own over that padding. The exports of the plot get
 * the same text added, as vector text in the SVG and drawn at full
 * resolution in the PNG, in the plot's own pass over the image where it
 * has one, so the image is encoded once.
 */

import { fitText, guardDestroy, measure, textWidth } from "./dom.js";
import {
  type PNGTopLayer,
  hasPNGTopLayer,
  resolvePageColours,
  setPNGTopLayer,
  svgImage,
} from "./export.js";
import { hideUnreadableColours } from "./paint.js";
import {
  type PlotPadding,
  type PlotomicsTheme,
  resolveTheme,
  textSizes,
  themePadding,
} from "./theme.js";
import type {
  PlotomicsData,
  PlotomicsFactory,
  PlotomicsInstance,
} from "./types.js";

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * Room a line of text takes above and below its baseline, as a share of its
 * size. This covers the font box of the common system fonts, as in the
 * plots.
 */
const ASCENT = 1.08;
const DESCENT = 0.26;
/** Space between the title and the subtitle, in px. */
const TITLE_GAP = 2;
/** Space between the title block and the plot, in px. */
const BLOCK_GAP = 10;
/** Space between the plot and the caption, in px. */
const CAPTION_GAP = 8;
/** Most lines a subtitle or a caption takes; the last is cut with an ellipsis. */
const MAX_LINES = 2;

/** The gaps between the title text of each element and its plot. */
const gaps = new WeakMap<Element, TitleGaps>();

/** The room between a plot box and the title text around it, in px. */
export interface TitleGaps {
  /** The gap under the title and the subtitle; 0 with neither. */
  above: number;
  /** The gap over the caption; 0 without one. */
  below: number;
}

/**
 * The gaps in px between the plot box of the plot in `el` and the title
 * text {@link withTitles} draws around it: under the title and the
 * subtitle, and over the caption, each 0 with no text there. They hold
 * nothing. A plot keeps what it draws inside its plot box, but a turned
 * axis title with too little room there may run on into these gaps before
 * it is cut. A stack's own titles are not counted: they sit over the
 * padding of its first plot, which the stack sets.
 */
export function titleGaps(el: Element): TitleGaps {
  return gaps.get(el) ?? { above: 0, below: 0 };
}

/**
 * The title options every plot takes. Each is plain text; an empty string,
 * the default, draws nothing, and a plot with none of the three looks as it
 * does without them. The text is left-aligned with the plot's left padding.
 * The plot gets the height the text leaves it, and the PNG and SVG exports
 * keep the text.
 */
export interface TitleOptions {
  /**
   * A title above the plot, in semibold at the title size (18 px at the
   * default font size of 14) in the theme's foreground colour. One line; a
   * title longer than the plot is wide is cut with an ellipsis.
   */
  title?: string;
  /**
   * A subtitle under the title, at 14 px in the theme's muted colour, such
   * as the data, the number of samples or the method. It wraps onto a
   * second line, and the second line is cut with an ellipsis.
   */
  subtitle?: string;
  /**
   * A caption under the plot, at 12 px in the theme's muted colour, such
   * as the source of the data. It wraps onto a second line, and the second
   * line is cut with an ellipsis.
   */
  caption?: string;
}

/** The three title texts, each a string, empty for none. */
export interface TitleTexts {
  title: string;
  subtitle: string;
  caption: string;
}

/** One line of title text, as {@link layoutTitles} places it. */
export interface TitleLine {
  role: "title" | "subtitle" | "caption";
  /** The text, cut to fit. */
  text: string;
  /** Left edge, in px from the left of the element. */
  x: number;
  /** Baseline, in px from the top of the element. */
  y: number;
  /** Text size in px. */
  size: number;
}

/** Where the title text goes, and the room it takes from the plot. */
export interface TitleLayout {
  lines: TitleLine[];
  /**
   * Height in px the title and the subtitle take above the plot, the gap
   * under them included; 0 with neither.
   */
  top: number;
  /**
   * Height in px the caption takes under the plot, the gap above it
   * included; 0 without one.
   */
  bottom: number;
}

/**
 * Break `text` into lines at most `maxWidth` px wide at `size` px in
 * `fontFamily`, at spaces, measured as {@link textWidth} does. Runs of
 * white space, line breaks among them, count as one space. With more
 * text than `maxLines` lines hold, the last line takes the rest and is cut
 * with an ellipsis; so is a word wider than a line. `style` is what goes
 * before the size in a CSS font, such as "600". Lines that not even an
 * ellipsis fits are left out.
 */
export function wrapText(
  text: string,
  maxWidth: number,
  size: number,
  fontFamily: string,
  maxLines = Number.POSITIVE_INFINITY,
  style = "",
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length || maxLines < 1 || !(maxWidth > 0)) return [];
  const fits = (s: string) => textWidth(s, size, fontFamily, style) <= maxWidth;
  const lines: string[] = [];
  let line = "";
  let i = 0;
  for (; i < words.length; i += 1) {
    const word = words[i] as string;
    const next = line ? `${line} ${word}` : word;
    if (!line || fits(next)) {
      line = next;
      continue;
    }
    // The line is full. The last line the room allows takes the rest.
    if (lines.length === maxLines - 1) break;
    lines.push(line);
    line = word;
  }
  if (i < words.length) line = [line, ...words.slice(i)].join(" ");
  lines.push(line);
  return lines
    .map((l) => fitText(l, maxWidth, size, fontFamily, style))
    .filter((l) => l !== "");
}

/** The text of a title option: a string, trimmed, or "" for anything else. */
function titleText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Where the title, the subtitle and the caption go in an element `width` x
 * `height` px with `theme`, and the room they take from the plot.
 *
 * The title and the subtitle start at the top padding and the caption ends
 * at the bottom padding, each line left-aligned with the left padding and
 * as wide as the element less the left and right padding. The title takes
 * one line, cut with an ellipsis; the subtitle and the caption take up to
 * two, the second cut with an ellipsis (see {@link wrapText}). The plot
 * keeps the rest of the height: its top padding grows by `top` and its
 * bottom padding by `bottom`.
 */
export function layoutTitles(
  texts: Partial<TitleTexts>,
  width: number,
  height: number,
  theme: Pick<PlotomicsTheme, "fontFamily" | "fontSize" | "padding">,
): TitleLayout {
  const pad = themePadding(theme);
  const sizes = textSizes(theme);
  const room = width - pad.left - pad.right;
  const family = theme.fontFamily;
  const lines: TitleLine[] = [];
  const asc = (size: number) => Math.ceil(ASCENT * size);
  const desc = (size: number) => Math.ceil(DESCENT * size);
  const step = (size: number) => Math.ceil((ASCENT + DESCENT) * size);

  const title = wrapText(
    titleText(texts.title),
    room,
    sizes.title,
    family,
    1,
    "600",
  );
  const subtitle = wrapText(
    titleText(texts.subtitle),
    room,
    sizes.subtitle,
    family,
    MAX_LINES,
  );
  const caption = wrapText(
    titleText(texts.caption),
    room,
    sizes.caption,
    family,
    MAX_LINES,
  );

  // The title block, down from the top padding.
  let y = pad.top;
  let bottomOfBlock = pad.top;
  for (const text of title) {
    const base = y + asc(sizes.title);
    lines.push({
      role: "title",
      text,
      x: pad.left,
      y: base,
      size: sizes.title,
    });
    bottomOfBlock = base + desc(sizes.title);
    y = bottomOfBlock + TITLE_GAP;
  }
  subtitle.forEach((text, k) => {
    const base = y + asc(sizes.subtitle) + k * step(sizes.subtitle);
    lines.push({
      role: "subtitle",
      text,
      x: pad.left,
      y: base,
      size: sizes.subtitle,
    });
    bottomOfBlock = base + desc(sizes.subtitle);
  });
  const top = bottomOfBlock > pad.top ? bottomOfBlock - pad.top + BLOCK_GAP : 0;

  // The caption, up from the bottom padding: its last line ends there.
  let bottom = 0;
  if (caption.length) {
    const last = height - pad.bottom - desc(sizes.caption);
    caption.forEach((text, k) => {
      lines.push({
        role: "caption",
        text,
        x: pad.left,
        y: last - (caption.length - 1 - k) * step(sizes.caption),
        size: sizes.caption,
      });
    });
    bottom =
      CAPTION_GAP +
      asc(sizes.caption) +
      (caption.length - 1) * step(sizes.caption) +
      desc(sizes.caption);
  }
  return { lines, top, bottom };
}

/** SVG text nodes for the lines of a title layout, made in `doc`. */
function titleNodes(
  doc: Document,
  layout: TitleLayout,
  theme: Pick<PlotomicsTheme, "fontFamily" | "foreground" | "muted">,
): SVGTextElement[] {
  return layout.lines.map((line) => {
    const t = doc.createElementNS(SVG_NS, "text") as SVGTextElement;
    t.setAttribute("x", String(line.x));
    t.setAttribute("y", String(line.y));
    t.setAttribute(
      "fill",
      line.role === "title" ? theme.foreground : theme.muted,
    );
    t.setAttribute("text-anchor", "start");
    t.setAttribute("font-family", theme.fontFamily);
    t.setAttribute("font-size", String(line.size));
    if (line.role === "title") t.setAttribute("font-weight", "600");
    t.setAttribute("data-plotomics-title", line.role);
    t.textContent = line.text;
    return t;
  });
}

/** Whether two paddings, either possibly null, are the same. */
function samePadding(a: PlotPadding | null, b: PlotPadding | null): boolean {
  if (!a || !b) return a === b;
  return (
    a.top === b.top &&
    a.right === b.right &&
    a.bottom === b.bottom &&
    a.left === b.left
  );
}

/** Options as a plain record, for the keys every plot shares. */
type AnyOptions = Record<string, unknown>;

/** What {@link withTitles} reads besides the options. */
export interface TitleSource {
  /**
   * A title the data carries, used when the `title` option is empty, as
   * the `meta.title` of the profile plot. Read on each `setData()`.
   */
  titleFromData?: (data: PlotomicsData | undefined) => unknown;
}

/**
 * Give a component factory the {@link TitleOptions}: `title`, `subtitle`
 * and `caption`.
 *
 * The returned factory makes the plot as `factory` does and draws the text
 * in an SVG layer over the plot's padding. The plot's own layout does not
 * change: the wrapper grows the theme padding the plot is given, at the
 * top by the room the title and the subtitle take and at the bottom by the
 * room of the caption, so the plot draws in the rest of the element. The
 * text follows `setOptions()`, `setData()` (see {@link TitleSource}) and
 * `resize()`, and `exportSVG()` and `exportPNG()` add it to the plot's
 * export, at any scale. With all three texts empty the plot gets its
 * options as they are and the wrapper adds nothing to the page.
 *
 * Every other method and property of the instance, such as `resetView()`,
 * is the plot's own.
 *
 * ```ts
 * export const createMyPlot = withTitles(createMyPlotUntitled);
 * const plot = createMyPlot(el, {
 *   data,
 *   options: { title: "Survival by stage", caption: "Source: TCGA" },
 * });
 * ```
 */
export function withTitles<O, I extends PlotomicsInstance<O>>(
  factory: PlotomicsFactory<O, I>,
  source: TitleSource = {},
): PlotomicsFactory<O, I> {
  return (el, initial) => {
    const given: TitleTexts = { title: "", subtitle: "", caption: "" };
    /** Take the title keys out of `options` into `given`; whether any was there. */
    const takeTitles = (options: AnyOptions): boolean => {
      let any = false;
      for (const key of ["title", "subtitle", "caption"] as const) {
        if (!(key in options)) continue;
        any = true;
        given[key] = titleText(options[key]);
        delete options[key];
      }
      return any;
    };
    const themeIn = (options: AnyOptions): Partial<PlotomicsTheme> => {
      const t = options.theme;
      return t && typeof t === "object" ? (t as Partial<PlotomicsTheme>) : {};
    };

    const first: AnyOptions = { ...((initial.options ?? {}) as AnyOptions) };
    takeTitles(first);
    let dataTitle = titleText(source.titleFromData?.(initial.data));
    let userTheme: Partial<PlotomicsTheme> = { ...themeIn(first) };
    let size: { width: number; height: number } | null = null;
    /** The padding the plot was given for the titles; null for its own. */
    let sent: PlotPadding | null = null;
    let layer: SVGSVGElement | null = null;

    const texts = (): TitleTexts => ({
      ...given,
      title: given.title || dataTitle,
    });
    const active = () => {
      const t = texts();
      return t.title !== "" || t.subtitle !== "" || t.caption !== "";
    };
    const theme = () => resolveTheme(userTheme);
    const currentSize = () => {
      if (!size) size = measure(el);
      return size;
    };
    const layout = (width: number, height: number) =>
      layoutTitles(texts(), width, height, theme());

    /**
     * The padding change that gives the plot the room it needs now, or
     * null when it has it: the theme padding grown by the titles, or the
     * user's own padding back when the titles are gone.
     */
    function paddingChange(): Partial<PlotomicsTheme> | null {
      let want: PlotPadding | null = null;
      gaps.delete(el);
      if (active()) {
        const { width, height } = currentSize();
        const pad = themePadding(theme());
        const room = layout(width, height);
        want = {
          ...pad,
          top: pad.top + room.top,
          bottom: pad.bottom + room.bottom,
        };
        // Set before the plot draws in the padding it is given.
        gaps.set(el, {
          above: room.top > 0 ? BLOCK_GAP : 0,
          below: room.bottom > 0 ? CAPTION_GAP : 0,
        });
      }
      if (samePadding(want, sent)) return null;
      sent = want;
      return { padding: want ?? userTheme.padding };
    }

    /** The theme to send with `options`, with the padding the titles need. */
    function withPadding(
      options: AnyOptions,
      change: Partial<PlotomicsTheme> | null,
    ) {
      if (!options.theme && !change) return;
      options.theme = {
        ...themeIn(options),
        ...(sent ? { padding: sent } : (change ?? {})),
      };
    }

    function draw() {
      if (!active()) {
        layer?.remove();
        layer = null;
        return;
      }
      const { width, height } = currentSize();
      const th = theme();
      if (!layer) {
        layer = document.createElementNS(SVG_NS, "svg") as SVGSVGElement;
        layer.setAttribute("data-plotomics-titles", "");
        layer.style.cssText =
          "position:absolute;left:0;top:0;pointer-events:none;overflow:visible;";
      }
      // Last in the element, so it is drawn over the plot's frame.
      if (layer.parentNode !== el || el.lastChild !== layer)
        el.appendChild(layer);
      layer.setAttribute("width", String(width));
      layer.setAttribute("height", String(height));
      layer.replaceChildren(...titleNodes(document, layout(width, height), th));
      hideUnreadableColours(el, th, layer);
    }

    /** `svgText` with the title text added, in the coordinates of its view box. */
    function titledSVG(svgText: string): string {
      const doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
      const root = doc.documentElement;
      if (root.localName !== "svg" || doc.querySelector("parsererror")) {
        return svgText;
      }
      const w = Number.parseFloat(root.getAttribute("width") ?? "");
      const h = Number.parseFloat(root.getAttribute("height") ?? "");
      const box = (root.getAttribute("viewBox") ?? `0 0 ${w} ${h}`)
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      const [x0 = 0, y0 = 0, vw = 0, vh = 0] = box;
      if (!(vw > 0 && vh > 0)) return svgText;
      // The view box starts at the element's top left corner, the padding
      // included, so the text goes where it is on screen.
      const th = theme();
      const g = doc.createElementNS(SVG_NS, "g");
      g.setAttribute("transform", `translate(${x0} ${y0})`);
      for (const t of titleNodes(doc, layout(vw, vh), th)) g.appendChild(t);
      hideUnreadableColours(el, th, g);
      resolvePageColours(g, el);
      root.appendChild(g);
      const xml = new XMLSerializer().serializeToString(root);
      return `<?xml version="1.0" encoding="UTF-8"?>\n${xml}`;
    }

    /**
     * The title text for a PNG of the element `pixelWidth` x `pixelHeight`
     * px, in CSS px, and the size in CSS px the image spans; null with no
     * text.
     */
    function pngTitles(
      pixelWidth: number,
      pixelHeight: number,
    ): PNGTopLayer | null {
      const { width } = currentSize();
      const k = pixelWidth / width;
      if (!active() || !(k > 0) || !(pixelHeight > 0)) return null;
      // The image covers the element: its height in CSS px places the
      // caption at its bottom, as on screen.
      const height = pixelHeight / k;
      const th = theme();
      const svg = document.createElementNS(SVG_NS, "svg") as SVGSVGElement;
      for (const t of titleNodes(document, layout(width, height), th)) {
        svg.appendChild(t);
      }
      hideUnreadableColours(el, th, svg);
      return { svg, width, height };
    }

    /**
     * `png` with the title text drawn over it, at its resolution, for a
     * PNG the plot made without compositePNG: decoded and encoded again.
     */
    async function titledPNG(png: Blob): Promise<Blob | null> {
      const bitmap = await createImageBitmap(png);
      const top = pngTitles(bitmap.width, bitmap.height);
      if (!top) {
        bitmap.close();
        return png;
      }
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        bitmap.close();
        return png;
      }
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      const image = await svgImage(
        top.svg,
        { x: 0, y: 0, width: top.width, height: top.height },
        canvas.width,
        canvas.height,
        el,
      );
      if (image) ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      return new Promise((resolve, reject) => {
        try {
          canvas.toBlob(resolve, "image/png");
        } catch (err) {
          reject(err);
        }
      });
    }

    withPadding(first, paddingChange());
    const inner = factory(el, {
      data: initial.data,
      options: first as Partial<O>,
    });
    draw();
    // The plot's PNG takes the text in its own pass over the image.
    setPNGTopLayer(el, pngTitles);

    const own: Partial<PlotomicsInstance<O>> = {
      setData(next) {
        if (source.titleFromData) {
          dataTitle = titleText(source.titleFromData(next));
          const change = paddingChange();
          if (change) {
            const options: AnyOptions = {};
            withPadding(options, change);
            inner.setOptions(options as Partial<O>);
          }
        }
        inner.setData(next);
        draw();
      },
      setOptions(next) {
        const options: AnyOptions = { ...((next ?? {}) as AnyOptions) };
        const titled = takeTitles(options);
        if (options.theme) userTheme = { ...userTheme, ...themeIn(options) };
        withPadding(options, paddingChange());
        // A change to the titles alone leaves the plot as it is.
        if (!titled || Object.keys(options).length > 0) {
          inner.setOptions(options as Partial<O>);
        }
        draw();
      },
      resize(width, height) {
        size = { width, height };
        const change = paddingChange();
        if (change) {
          const options: AnyOptions = {};
          withPadding(options, change);
          inner.setOptions(options as Partial<O>);
        }
        inner.resize(width, height);
        draw();
      },
      destroy() {
        inner.destroy();
        gaps.delete(el);
        setPNGTopLayer(el, null);
        layer?.remove();
        layer = null;
      },
    };
    if (inner.exportSVG) {
      const exportSVG = inner.exportSVG;
      own.exportSVG = () => {
        const out = exportSVG.call(inner);
        return out && active() ? titledSVG(out) : out;
      };
    }
    if (inner.exportPNG) {
      const exportPNG = inner.exportPNG;
      own.exportPNG = async (scale?: number) => {
        const out = await exportPNG.call(inner, scale);
        // A PNG from compositePNG has the text already.
        return out && active() && !hasPNGTopLayer(out) ? titledPNG(out) : out;
      };
    }

    // Every other member is the plot's own, its getters read live.
    const instance = {} as I;
    for (const key of Object.keys(inner)) {
      const d = Object.getOwnPropertyDescriptor(
        inner,
        key,
      ) as PropertyDescriptor;
      if (typeof d.value === "function") {
        const fn = d.value as (...args: unknown[]) => unknown;
        d.value = (...args: unknown[]) => fn.apply(inner, args);
      } else if (d.get || d.set) {
        const { get, set } = d;
        if (get) d.get = () => get.call(inner);
        if (set) d.set = (v: unknown) => set.call(inner, v);
      }
      Object.defineProperty(instance, key, d);
    }
    for (const [key, value] of Object.entries(own)) {
      Object.defineProperty(instance, key, {
        value,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    }
    return guardDestroy(instance);
  };
}
