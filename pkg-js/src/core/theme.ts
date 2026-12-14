/**
 * The visual theme all components share, for a consistent look that is ready
 * for publication.
 */
export interface PlotomicsTheme {
  /**
   * The colour behind the plot, the padding included, on screen and in the
   * PNG and SVG exports. A CSS custom property such as "var(--bg)", as any
   * theme colour, takes the value it has on the plot's element when the
   * plot draws. After the page changes the property, what the plot drew on
   * a canvas keeps the old colour until it draws again, as on `resize()` or
   * `setOptions()`.
   */
  background: string;
  foreground: string;
  muted: string;
  grid: string;
  axis: string;
  fontFamily: string;
  fontSize: number;
  /**
   * Categorical palette. The default is {@link TOL_BRIGHT}, Paul Tol's
   * bright palette (7 colours, colour-blind safe); past 7 categories the
   * components switch to {@link PALETTE_20}, and so they do past the 8
   * colours of {@link OKABE_ITO}, the default before 0.3.0. Any other
   * palette set here is used as given, its colours repeating past its end.
   * It is an ordered list: the first colour goes to the first group,
   * category or class in the plot's order, the second to the second, and so
   * on. Colours are never matched to groups by name.
   *
   * The name of a built-in palette (see {@link PALETTES}), such as
   * "okabe-ito", also works where a theme is passed in, as R and Python
   * send it: {@link resolveTheme} turns it into the colours.
   */
  categorical: string[];
  /**
   * Space in px between the edge of the plot's element and everything the
   * plot draws: axes, tick labels, titles, legends and colour bars. A number
   * sets all four sides, and an object `{ top, right, bottom, left }` sets
   * each side, a side left out taking the default of
   * {@link DEFAULT_PADDING} px. The space takes the theme background, and
   * the PNG and SVG exports keep it. A value that is not a finite number of
   * 0 or more counts as the default. See {@link themePadding}.
   */
  padding?: number | Partial<PlotPadding>;
}

/** Space in px on each side of a plot. */
export interface PlotPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** The padding of the default theme, in px on each side. */
export const DEFAULT_PADDING = 10;

/**
 * Paul Tol's bright palette, 7 colours, in his order: blue, red, green,
 * yellow, cyan, purple and grey. It is the default categorical palette.
 * Under simulated deuteranopia and protanopia its closest two colours
 * differ more than those of Okabe-Ito, and its colours are less
 * saturated, so large areas, such as treemap tiles, read calmer. Every
 * colour has a contrast of 3:1 or more on the dark theme background.
 */
export const TOL_BRIGHT = [
  "#4477AA", // blue
  "#EE6677", // red
  "#228833", // green
  "#CCBB44", // yellow
  "#66CCEE", // cyan
  "#AA3377", // purple
  "#BBBBBB", // grey
];

/**
 * Paul Tol's muted palette, 9 colours, in his order. Two of its colours,
 * indigo and wine, are hard to see on a dark background.
 */
export const TOL_MUTED = [
  "#CC6677", // rose
  "#332288", // indigo
  "#DDCC77", // sand
  "#117733", // green
  "#88CCEE", // cyan
  "#882255", // wine
  "#44AA99", // teal
  "#999933", // olive
  "#AA4499", // purple
];

/**
 * Tableau 10, 10 colours. With red-green colour blindness its red and its
 * green look almost the same.
 */
export const TABLEAU_10 = [
  "#4E79A7", // blue
  "#F28E2B", // orange
  "#E15759", // red
  "#76B7B2", // teal
  "#59A14F", // green
  "#EDC948", // yellow
  "#B07AA1", // purple
  "#FF9DA7", // pink
  "#9C755F", // brown
  "#BAB0AC", // grey
];

/** Okabe-Ito colour-blind safe palette, 8 colours; the default before 0.3.0. */
export const OKABE_ITO = [
  "#0072B2", // blue
  "#E69F00", // orange
  "#009E73", // green
  "#D55E00", // vermillion
  "#CC79A7", // reddish purple
  "#56B4E9", // sky blue
  "#F0E442", // yellow
  "#999999", // grey
];

/**
 * scanpy's default palette for 9 to 20 clusters (`default_20`): matplotlib's
 * tab20 reordered, with three colours replaced and two added.
 */
export const PALETTE_20 = [
  "#1f77b4",
  "#ff7f0e",
  "#279e68",
  "#d62728",
  "#aa40fc",
  "#8c564b",
  "#e377c2",
  "#b5bd61",
  "#17becf",
  "#aec7e8",
  "#ffbb78",
  "#98df8a",
  "#ff9896",
  "#c5b0d5",
  "#c49c94",
  "#f7b6d2",
  "#dbdb8d",
  "#9edae5",
  "#ad494a",
  "#8c6d31",
];

/** The name of a built-in categorical palette. */
export type PaletteName =
  | "tol-bright"
  | "tol-muted"
  | "okabe-ito"
  | "tableau-10"
  | "palette-20";

/** The built-in categorical palettes by name. */
export const PALETTES: Readonly<Record<PaletteName, readonly string[]>> = {
  "tol-bright": TOL_BRIGHT,
  "tol-muted": TOL_MUTED,
  "okabe-ito": OKABE_ITO,
  "tableau-10": TABLEAU_10,
  "palette-20": PALETTE_20,
};

/**
 * The colours of a built-in palette (see {@link PALETTES}) named by
 * `value`, as a new array, or null when `value` names none. The name is
 * read without case, and a space or an underscore counts as a hyphen, so
 * "Okabe_Ito" names "okabe-ito". An array of one name counts as the name,
 * as R sends a single string.
 */
export function namedPalette(value: unknown): string[] | null {
  const one = Array.isArray(value) && value.length === 1 ? value[0] : value;
  if (typeof one !== "string") return null;
  const key = one
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-");
  const colours = (PALETTES as Record<string, readonly string[]>)[key];
  return colours ? [...colours] : null;
}

export const defaultTheme: PlotomicsTheme = {
  background: "#ffffff",
  foreground: "#1a1a1a",
  muted: "#6b7280",
  grid: "#e5e7eb",
  axis: "#374151",
  fontFamily:
    "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif",
  fontSize: 12,
  categorical: TOL_BRIGHT,
  padding: DEFAULT_PADDING,
};

export const darkTheme: PlotomicsTheme = {
  ...defaultTheme,
  background: "#0b0f19",
  foreground: "#e5e7eb",
  muted: "#9ca3af",
  grid: "#1f2937",
  axis: "#9ca3af",
};

/** Text sizes in px for each role in a chart. */
export interface TextSizes {
  /** Tick labels, category labels, legend entries and value labels. */
  label: number;
  /** Axis titles and legend titles. */
  axisTitle: number;
  /** Plot titles, drawn in semibold. */
  title: number;
  /** Subtitles under the plot title. */
  subtitle: number;
  /** Captions under the plot, such as a source note. */
  caption: number;
  /**
   * Dense labels that have to stay compact: bar labels under a profile, the
   * counts of a risk table, labels inside cells.
   */
  small: number;
}

/**
 * The text size of each role, scaled from `theme.fontSize`. With the default
 * of 12 they are 11 px for labels, 13 px for axis and legend titles, 15 px
 * for plot titles, 12 px for subtitles, 10.5 px for captions and 9 px for
 * dense labels. A size that is not a positive number counts as 12.
 */
export function textSizes(theme: Pick<PlotomicsTheme, "fontSize">): TextSizes {
  const base =
    Number.isFinite(theme.fontSize) && theme.fontSize > 0 ? theme.fontSize : 12;
  const k = base / 12;
  const round = (v: number) => Math.round(v * 10) / 10;
  return {
    label: round(11 * k),
    axisTitle: round(13 * k),
    title: round(15 * k),
    subtitle: round(12 * k),
    caption: round(10.5 * k),
    small: round(9 * k),
  };
}

/**
 * The padding of a theme as four sides in px. A number sets every side and
 * an object each side it names. A side that is missing, or not a finite
 * number of 0 or more (negative, NaN, Infinity, a string), takes
 * {@link DEFAULT_PADDING}, and so does every side for any other value.
 */
export function themePadding(
  theme: Pick<PlotomicsTheme, "padding">,
): PlotPadding {
  const d = DEFAULT_PADDING;
  const valid = (v: unknown): v is number =>
    typeof v === "number" && Number.isFinite(v) && v >= 0;
  const p: unknown = theme.padding;
  if (valid(p)) return { top: p, right: p, bottom: p, left: p };
  if (p !== null && typeof p === "object" && !Array.isArray(p)) {
    const side = (key: keyof PlotPadding) => {
      const v = (p as Record<string, unknown>)[key];
      return valid(v) ? v : d;
    };
    return {
      top: side("top"),
      right: side("right"),
      bottom: side("bottom"),
      left: side("left"),
    };
  }
  return { top: d, right: d, bottom: d, left: d };
}

/**
 * Merge a partial theme onto a base (defaults to {@link defaultTheme}). A
 * `categorical` that names a built-in palette (see {@link namedPalette})
 * becomes its colours. Any other single string there names no palette and
 * gives the base palette, with a console warning.
 */
export function resolveTheme(
  partial?: Partial<PlotomicsTheme>,
  base: PlotomicsTheme = defaultTheme,
): PlotomicsTheme {
  if (!partial) return { ...base };
  const out = { ...base, ...partial };
  const given: unknown = partial.categorical;
  const named = namedPalette(given);
  if (named) {
    out.categorical = named;
  } else if (typeof given === "string") {
    console.warn(
      `plotomics: ${JSON.stringify(given)} names no palette; the default ` +
        `palette is used. The names are ${Object.keys(PALETTES).join(", ")}.`,
    );
    out.categorical = base.categorical;
  }
  return out;
}
