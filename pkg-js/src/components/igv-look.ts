/**
 * The plotomics look for the igv genome viewer.
 *
 * igv.js draws its own view: a ruler, an ideogram, the tracks and a boxed
 * name on each track. These helpers dress one browser at a time in the
 * default theme, with no global CSS and no change to igv.js for other
 * browsers on the page:
 *
 * - a style sheet for the shadow root igv.js draws in, so track names lose
 *   their boxes and take the theme's muted text colour and font;
 * - wrappers around the drawing methods of each track of the browser, which
 *   turn the black and red of the ruler, the ideogram and the data axes into
 *   quiet greys, and the default navy of features into a theme colour;
 * - a track name for the SVG igv.js builds, drawn the same way as on screen,
 *   so `exportSVG` and `exportPNG` show what the page shows.
 *
 * The module imports nothing from igv.js, so the unit tests can run it in
 * plain Node on stand-in tracks and contexts. Each wrapper checks that the
 * method it wraps exists, so an igv.js without one keeps its own look there.
 */
import {
  type PlotomicsTheme,
  defaultTheme,
  rgbToHex,
  textSizes,
} from "../core/index.js";

/** The colours and text of the igv view, taken from a theme. */
export interface IgvLook {
  /** The background of the view. */
  background: string;
  /** Track names, ruler labels and axis labels. */
  text: string;
  /** A track name under the pointer. */
  strong: string;
  /** Ruler ticks, axis lines and the outline of the ideogram. */
  line: string;
  /** The box on the ideogram that marks the region in view. */
  mark: string;
  /** Features that igv.js would draw in its default navy. */
  feature: string;
  /** Drag handles at the left of each track. */
  handle: string;
  /** The ground under a track name, so it reads over the data. */
  labelBackground: string;
  fontFamily: string;
  /** Size in px of track names and ruler labels. */
  labelSize: number;
  /**
   * Least size in px of the text igv.js draws in a track, such as feature
   * names and the values of a data axis. Larger text keeps its size.
   */
  smallSize: number;
}

type RGBA = [number, number, number, number];

const NAMED: Record<string, RGBA> = {
  black: [0, 0, 0, 1],
  white: [255, 255, 255, 1],
  red: [255, 0, 0, 1],
};

/** A CSS colour as red, green, blue (0 to 255) and alpha; null if unknown. */
export function parseColor(value: string): RGBA | null {
  const v = value.trim().toLowerCase();
  const named = NAMED[v];
  if (named) return [...named];
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(v)?.[1];
  if (hex) {
    const full =
      hex.length === 3
        ? hex
            .split("")
            .map((c) => c + c)
            .join("")
        : hex;
    return [
      Number.parseInt(full.slice(0, 2), 16),
      Number.parseInt(full.slice(2, 4), 16),
      Number.parseInt(full.slice(4, 6), 16),
      1,
    ];
  }
  const fn = /^rgba?\(([^)]*)\)$/.exec(v)?.[1];
  if (!fn) return null;
  const parts = fn
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(Number);
  if (parts.length < 3 || parts.length > 4 || parts.some((n) => !(n >= 0))) {
    return null;
  }
  const [r, g, b, a = 1] = parts as [number, number, number, number?];
  return [r, g, b, a];
}

function rgba([r, g, b]: RGBA, alpha: number): string {
  return alpha >= 1
    ? rgbToHex([r, g, b])
    : `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${alpha})`;
}

/** `a` moved toward `b` by `t` (0 to 1), as a hex colour. */
function mix(a: string, b: string, t: number): string {
  const x = parseColor(a) ?? [0, 0, 0, 1];
  const y = parseColor(b) ?? [255, 255, 255, 1];
  return rgbToHex([
    x[0] + (y[0] - x[0]) * t,
    x[1] + (y[1] - x[1]) * t,
    x[2] + (y[2] - x[2]) * t,
  ]);
}

/** The look of the igv view in `theme`. */
export function igvLook(theme: PlotomicsTheme = defaultTheme): IgvLook {
  return {
    background: theme.background,
    text: theme.muted,
    strong: theme.foreground,
    line: mix(theme.muted, theme.background, 0.4),
    mark: theme.axis,
    feature: theme.categorical[0] ?? theme.axis,
    handle: theme.grid,
    labelBackground: theme.background,
    fontFamily: theme.fontFamily,
    labelSize: textSizes(theme).label,
    smallSize: textSizes(theme).small,
  };
}

/** Space in px at each side of a track name, on screen and in the SVG. */
const LABEL_PAD_X = 3;

/**
 * CSS for the shadow root of one igv browser. It comes after the sheet of
 * igv.js, so its rules win at the same specificity.
 */
export function igvStyleSheet(look: IgvLook): string {
  const font = look.fontFamily;
  return [
    `.igv-container{background-color:${look.background};font-family:${font}}`,
    `.igv-navbar{background-color:${look.background};border-color:${look.handle};color:${look.text};font-family:${font}}`,
    `.igv-navbar select,.igv-navbar input,.igv-navbar-button{font-family:${font} !important}`,
    `.igv-track-label{border:none;border-radius:2px;background-color:${look.labelBackground};color:${look.text};font-family:${font};font-size:${look.labelSize}px;line-height:1.4;padding:0 ${LABEL_PAD_X}px}`,
    `.igv-track-label:hover,.igv-track-label:focus,.igv-track-label:active{background-color:${look.handle};color:${look.strong}}`,
    `.igv-track-drag-column .igv-track-drag-handle-color{background-color:${look.handle}}`,
    `.igv-gear-menu-column>div>div{color:${look.line}}`,
  ].join("\n");
}

/**
 * A CSS font with its family set to `family`; the weight stays, and so does
 * the size, except a size in px under `minSize`, which becomes `minSize`.
 */
export function themeFont(font: string, family: string, minSize = 0): string {
  const m = /^(.*?)(\d*\.?\d+(?:px|pt|em|rem|%))(\s*\/\s*\S+)?\s+\S.*$/i.exec(
    font.trim(),
  );
  if (!m) return font;
  let size = m[2] as string;
  if (/px$/i.test(size) && Number.parseFloat(size) < minSize) {
    size = `${minSize}px`;
  }
  return `${m[1]}${size}${m[3] ?? ""} ${family}`;
}

function isGrey([r, g, b]: RGBA): boolean {
  return Math.abs(r - g) < 3 && Math.abs(g - b) < 3;
}

/** Red as igv.js draws the region in view on the ideogram. */
function isMark([r, g, b]: RGBA): boolean {
  return r > 200 && g < 60 && b < 60;
}

/** The dark red igv.js gives a centromere. */
function isCentromere([r, g, b]: RGBA): boolean {
  return r >= 100 && r <= 200 && g < 40 && b < 40;
}

/**
 * The colour for a fill or a line of the ruler or a data axis. Black and
 * dark greys turn into the muted text colour (fills, which are the
 * labels) or the line grey (lines); red into the mark colour. Light greys,
 * white and every other colour stay.
 */
export function chromeColor(
  value: string,
  role: "fill" | "stroke",
  look: IgvLook,
): string {
  const c = parseColor(value);
  if (!c) return value;
  if (isMark(c)) return look.mark;
  if (isGrey(c) && c[0] < 200) return role === "fill" ? look.text : look.line;
  return value;
}

/**
 * The colour for a fill or a line of the ideogram. The grey stains of the
 * cytobands keep their order on a lighter scale, the centromere and the
 * outline take the line grey, and the red box over the region in view takes
 * the mark colour.
 */
export function ideogramColor(
  value: string,
  role: "fill" | "stroke",
  look: IgvLook,
): string {
  const c = parseColor(value);
  if (!c) return value;
  if (isMark(c)) return look.mark;
  if (isCentromere(c)) return look.line;
  if (!isGrey(c)) return value;
  if (role === "stroke") return c[0] < 200 ? look.line : value;
  const s = Math.round(255 - (255 - c[0]) * 0.6);
  return rgba([s, s, s, 1], c[3]);
}

/** The default colour of igv.js features, rgb(0,0,150). */
function isFeatureDefault([r, g, b]: RGBA): boolean {
  return r === 0 && g === 0 && b === 150;
}

/**
 * The colour of a feature: the theme colour where igv.js would use its
 * default navy, with the same alpha. Every other colour stays.
 */
export function featureColor(value: unknown, look: IgvLook): unknown {
  if (typeof value !== "string") return value;
  const c = parseColor(value);
  if (!c || !isFeatureDefault(c)) return value;
  const theme = parseColor(look.feature);
  return theme ? rgba(theme, c[3]) : value;
}

/** How a context restyles what igv.js sets on it. */
export interface Restyle {
  fill?: (value: string) => string;
  stroke?: (value: string) => string;
  font?: (value: string) => string;
}

/**
 * `ctx` with every fillStyle, strokeStyle and font igv.js sets on it passed
 * through `restyle` first. Methods run on `ctx` itself, so a canvas context
 * and the SVG context of igv.js both work.
 */
export function restyleContext<T extends object>(ctx: T, restyle: Restyle): T {
  const bound = new Map<PropertyKey, unknown>();
  return new Proxy(ctx, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target);
      if (typeof value !== "function") return value;
      let fn = bound.get(prop);
      if (!fn) {
        fn = (value as (...args: unknown[]) => unknown).bind(target);
        bound.set(prop, fn);
      }
      return fn;
    },
    set(target, prop, value) {
      let v: unknown = value;
      if (typeof v === "string") {
        if (prop === "fillStyle" && restyle.fill) v = restyle.fill(v);
        else if (prop === "strokeStyle" && restyle.stroke) {
          v = restyle.stroke(v);
        } else if (prop === "font" && restyle.font) v = restyle.font(v);
      }
      return Reflect.set(target, prop, v, target);
    },
  });
}

/** The part of a drawing context the wrappers use. */
interface DrawContext {
  fillStyle: unknown;
  strokeStyle: unknown;
  font: string;
  save(): void;
  restore(): void;
}

type Method = (this: unknown, ...args: unknown[]) => unknown;

/** The parts of an igv.js track these helpers read. */
export interface IgvTrackLike {
  id?: unknown;
  type?: unknown;
  name?: unknown;
  draw?: unknown;
  paintAxis?: unknown;
  getColorForFeature?: unknown;
  /** The room over the first row of features, in px: igv.js's `margin`. */
  margin?: unknown;
  config?: unknown;
}

/** Where igv.js sets a track name: px from the top of its track. */
const LABEL_TOP = 8;

/**
 * The `margin` of a feature track whose config sets none: room for the
 * track name, which igv.js sets LABEL_TOP px from the top of the track in
 * a line 1.4 times its size, and 3 px, so the first row of features starts
 * under the name.
 */
export function featureMargin(look: IgvLook): number {
  return Math.ceil(LABEL_TOP + 1.4 * look.labelSize + 3);
}

const DRESSED = Symbol.for("plotomics.igv.dressed");

function isContext(value: unknown): value is DrawContext {
  return (
    value != null &&
    typeof value === "object" &&
    typeof (value as DrawContext).save === "function" &&
    typeof (value as DrawContext).restore === "function"
  );
}

/**
 * Put `wrap` around the method `name` of `obj`, on `obj` alone. igv.js
 * gives some methods through a getter on the class (a wig track hands out
 * a do-nothing axis for a heatmap), so the method is read again at each
 * call. False when there is no such method.
 */
function wrapMethod(
  obj: object,
  name: string,
  wrap: (fn: Method, self: unknown, args: unknown[]) => unknown,
): boolean {
  let desc: PropertyDescriptor | undefined;
  for (let o: object | null = obj; o && !desc; o = Object.getPrototypeOf(o)) {
    desc = Object.getOwnPropertyDescriptor(o, name);
  }
  if (!desc) return false;
  const getter = desc.get;
  const value: unknown = desc.value;
  const read = (): unknown => (getter ? getter.call(obj) : value);
  if (typeof read() !== "function") return false;
  Object.defineProperty(obj, name, {
    configurable: true,
    writable: true,
    enumerable: desc.enumerable ?? false,
    value(this: unknown, ...args: unknown[]) {
      const fn = read();
      return typeof fn === "function"
        ? wrap(fn as Method, this, args)
        : undefined;
    },
  });
  return true;
}

/**
 * Wrap `track.draw`, which igv.js calls with an options object that holds
 * the context. The options object gets the restyled context for the call
 * and its own context back after it.
 */
function wrapDraw(
  track: IgvTrackLike,
  restyle: Restyle,
  start: (ctx: DrawContext) => void,
  skip?: (options: Record<string, unknown>) => boolean,
): void {
  wrapMethod(track, "draw", (draw, self, args) => {
    const options = args[0] as Record<string, unknown> | undefined;
    const ctx = options?.context;
    if (!options || !isContext(ctx)) return draw.apply(self, args);
    if (skip?.(options)) return undefined;
    ctx.save();
    try {
      start(ctx);
      options.context = restyleContext(ctx, restyle);
      return draw.apply(self, args);
    } finally {
      options.context = ctx;
      ctx.restore();
    }
  });
}

/**
 * Dress one igv.js track in `look`, once. The ruler and the ideogram take
 * quiet greys; an ideogram with no cytobands draws nothing, where igv.js
 * draws an empty outline. Tracks with an axis get grey axis text and lines,
 * and feature tracks the theme colour and font, and, when their config sets
 * no `margin`, one that starts the features under the track name.
 */
export function dressTrack(track: unknown, look: IgvLook): void {
  if (track == null || typeof track !== "object") return;
  const t = track as IgvTrackLike & { [DRESSED]?: boolean };
  if (t[DRESSED]) return;
  t[DRESSED] = true;
  const font = (f: string) => themeFont(f, look.fontFamily, look.smallSize);
  const chrome: Restyle = {
    fill: (v) => chromeColor(v, "fill", look),
    stroke: (v) => chromeColor(v, "stroke", look),
    font,
  };
  if (t.id === "ruler" || t.type === "ruler") {
    wrapDraw(t, chrome, (ctx) => {
      ctx.fillStyle = look.text;
      ctx.strokeStyle = look.line;
      ctx.font = `${look.labelSize}px ${look.fontFamily}`;
    });
    return;
  }
  if (t.id === "ideogram" || t.type === "ideogram") {
    wrapDraw(
      t,
      {
        fill: (v) => ideogramColor(v, "fill", look),
        stroke: (v) => ideogramColor(v, "stroke", look),
        font,
      },
      // igv.js strokes the outline once before it sets a colour for it.
      (ctx) => {
        ctx.strokeStyle = look.line;
      },
      (options) =>
        !Array.isArray(options.features) || options.features.length === 0,
    );
    return;
  }
  wrapMethod(t, "paintAxis", (paint, self, args) => {
    const [ctx, ...rest] = args;
    if (!isContext(ctx)) return paint.apply(self, args);
    ctx.save();
    try {
      return paint.call(self, restyleContext(ctx, chrome), ...rest);
    } finally {
      ctx.restore();
    }
  });
  const colored = wrapMethod(t, "getColorForFeature", (colorFor, self, args) =>
    featureColor(colorFor.apply(self, args), look),
  );
  if (colored) {
    wrapDraw(t, { font }, (ctx) => {
      ctx.font = font(ctx.font);
    });
    // A track built from a config: one with no margin of its own.
    const config = t.config as { margin?: unknown } | null | undefined;
    if (
      typeof t.margin === "number" &&
      config != null &&
      typeof config === "object" &&
      config.margin === undefined
    ) {
      t.margin = Math.max(t.margin, featureMargin(look));
    }
  }
}

/** The parts of the SVG context of igv.js a track name uses. */
interface SvgLabelContext {
  fillStyle: unknown;
  font: string;
  saveWithTranslationAndClipRect(
    id: string,
    tx: number,
    ty: number,
    width: number,
    height: number,
    clipOffset: number,
  ): void;
  fillRect(x: number, y: number, width: number, height: number): void;
  fillText(text: string, x: number, y: number): void;
  restore(): void;
}

/** The parts of an igv.js track viewport a track name uses. */
interface LabelViewport {
  trackLabelElement?: { textContent: string | null } | null;
  trackView?: { track?: IgvTrackLike } | null;
}

let labelClip = 0;

/**
 * A stand-in for the method of an igv.js track viewport that draws the
 * track name into the SVG: the name in the theme's muted colour and font on
 * a light ground, with no box, as on screen.
 */
export function trackLabelSVG(look: IgvLook) {
  return function (
    this: LabelViewport,
    context: SvgLabelContext,
    tx: number,
    ty: number,
    width: number,
    height: number,
  ): void {
    const text = this.trackLabelElement?.textContent ?? "";
    const track = this.trackView?.track;
    const stem = String(track?.name || track?.id || "track").replace(/\W/g, "");
    labelClip += 1;
    context.saveWithTranslationAndClipRect(
      `${stem}_track_label_plotomics_${labelClip}`,
      tx,
      ty,
      width,
      height,
      0,
    );
    context.fillStyle = look.labelBackground;
    context.fillRect(0, 0, width, height);
    context.font = `${look.labelSize}px ${look.fontFamily}`;
    context.fillStyle = look.text;
    context.fillText(text, LABEL_PAD_X, height / 2 + 0.35 * look.labelSize);
    context.restore();
  };
}

/** The parts of an igv.js browser these helpers read. */
export interface IgvBrowserLike {
  trackViews?: { track?: unknown; viewports?: unknown[] }[];
  addTrack?: unknown;
}

const LABELLED = Symbol.for("plotomics.igv.labelled");

/**
 * Dress every track of `browser` and the track names of its viewports in
 * `look`. Tracks added later are dressed as igv.js adds them, before they
 * first draw. It is safe to call again: what is dressed stays as it is.
 */
export function dressBrowser(browser: IgvBrowserLike, look: IgvLook): void {
  const label = trackLabelSVG(look);
  for (const view of browser.trackViews ?? []) {
    dressTrack(view?.track, look);
    // The track takes the height of its new margin.
    (
      view as { checkContentHeight?: () => void } | null
    )?.checkContentHeight?.();
    for (const port of view?.viewports ?? []) {
      if (port == null || typeof port !== "object") continue;
      const p = port as {
        [LABELLED]?: boolean;
        renderTrackLabelSVG?: unknown;
      };
      if (p[LABELLED] || typeof p.renderTrackLabelSVG !== "function") continue;
      p[LABELLED] = true;
      p.renderTrackLabelSVG = label;
    }
  }
  const b = browser as IgvBrowserLike & { [DRESSED]?: boolean };
  if (b[DRESSED]) return;
  b[DRESSED] = true;
  wrapMethod(b, "addTrack", (addTrack, self, args) => {
    dressTrack(args[0], look);
    return addTrack.apply(self, args);
  });
}

/** Whether a genome or reference config names a cytoband file. */
function hasCytobands(genome: unknown): boolean {
  let g = genome;
  if (typeof g === "string") {
    if (!g.trim().startsWith("{")) return true;
    try {
      g = JSON.parse(g);
    } catch {
      return true;
    }
  }
  if (g == null || typeof g !== "object") return true;
  const r = g as Record<string, unknown>;
  return Boolean(r.cytobandURL || r.cytobandBbURL);
}

/**
 * A config with `showIdeogram: false` when its reference names no cytoband
 * file, as igv.js would draw an empty outline there. A genome given by its
 * id, and a config that sets `showIdeogram`, stay as they are.
 */
export function withLookDefaults(
  config: Record<string, unknown>,
): Record<string, unknown> {
  if (config.showIdeogram !== undefined) return config;
  const genome = config.reference ?? config.genome;
  if (genome === undefined || hasCytobands(genome)) return config;
  return { ...config, showIdeogram: false };
}
