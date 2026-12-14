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
  /**
   * The base text size in px, {@link DEFAULT_FONT_SIZE} (14) by default.
   * Every text role of a plot scales from it: see {@link textSizes}.
   */
  fontSize: number;
  /**
   * Categorical palette. The default is {@link TOL_BRIGHT}, Paul Tol's
   * bright palette, which is colour-blind safe. The plots take its six hues
   * for up to 6 categories and keep its grey, {@link MISSING_GREY}, for
   * missing values, as a category drawn in grey reads as missing. Past 6
   * categories they switch to {@link PALETTE_20}, past 20 to
   * {@link PALETTE_28} and past 28 to {@link PALETTE_100}, so up to 100
   * categories take 100 different colours. {@link OKABE_ITO}, the default
   * before 0.3.0, gives way to the same sets past its 8 colours. Any other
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

/** The base text size of the default theme, in px. */
export const DEFAULT_FONT_SIZE = 14;

/**
 * Paul Tol's bright palette, 7 colours, in his order: blue, red, green,
 * yellow, cyan, purple and grey. It is the default categorical palette, of
 * which the plots take the six hues: the grey is {@link MISSING_GREY}, the
 * colour of missing values. Under simulated deuteranopia and protanopia
 * its closest two colours differ more than those of Okabe-Ito, and its
 * colours are less saturated, so large areas, such as treemap tiles, read
 * calmer. Every colour has a contrast of 3:1 or more on the dark theme
 * background.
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
 * The grey of missing values, and of an "other" group that gathers the
 * rest: the last colour of {@link TOL_BRIGHT}, which Paul Tol keeps for
 * bad data. No colour of the default palettes is close to it.
 */
export const MISSING_GREY = "#BBBBBB";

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

/**
 * 100 colours for many groups, the first 100 of the Glasbey palette
 * "glasbey_bw_minc_20_maxl_70" ("glasbey_dark") of colorcet
 * (github.com/holoviz/colorcet, licence CC BY 4.0). A Glasbey palette adds
 * each colour as the one most distinct from those before it, so the first
 * colours of the list stay distinct however many are taken. This one holds no
 * colour of chroma under 20, so no grey, which would read as a missing
 * value, and none of lightness over 70, so none too pale to see on white.
 * The smallest CIEDE2000 difference between two neighbours in the list is
 * 10.3, and from any colour to {@link MISSING_GREY} 11.0.
 */
export const PALETTE_100 = [
  "#d70000",
  "#8c3cff",
  "#028800",
  "#00acc7",
  "#e7a500",
  "#ff7fd1",
  "#6c004f",
  "#583b00",
  "#005759",
  "#15e18d",
  "#0000dd",
  "#a2766a",
  "#bcb7ff",
  "#c004b9",
  "#645473",
  "#790000",
  "#0774d8",
  "#739b7d",
  "#ff7852",
  "#004b00",
  "#8f7b01",
  "#f3007b",
  "#8fba00",
  "#a67bb8",
  "#5a02a3",
  "#e3afaf",
  "#a03a52",
  "#a2c8c8",
  "#9e4b00",
  "#546745",
  "#bbc389",
  "#5f7b88",
  "#60383c",
  "#8388ff",
  "#390000",
  "#e353ff",
  "#305382",
  "#7fcaff",
  "#c5668f",
  "#00816a",
  "#929eb7",
  "#cc7407",
  "#7f2b8e",
  "#00bea4",
  "#2db152",
  "#4e33ff",
  "#00e500",
  "#ff00ce",
  "#c85848",
  "#e59cff",
  "#1da1ff",
  "#6e70ab",
  "#c89a69",
  "#78573b",
  "#04dae6",
  "#c1a3c4",
  "#ff6a8a",
  "#bb00fe",
  "#925380",
  "#9f0274",
  "#94a150",
  "#374425",
  "#af6dff",
  "#596d00",
  "#ff3147",
  "#838057",
  "#006d2e",
  "#8956af",
  "#5a4aa3",
  "#773516",
  "#86c39a",
  "#5f1123",
  "#d58581",
  "#a42918",
  "#0088b1",
  "#cb0044",
  "#ffa056",
  "#eb4e00",
  "#6c9700",
  "#538649",
  "#755a00",
  "#c8c440",
  "#92d370",
  "#4b9894",
  "#4d230d",
  "#61345c",
  "#8400cf",
  "#8b0031",
  "#9f6e32",
  "#ac8499",
  "#c63189",
  "#025438",
  "#086b84",
  "#87a8ec",
  "#6466ef",
  "#c45dba",
  "#019f70",
  "#815159",
  "#836f8c",
  "#b3c0da",
];

/**
 * 28 colours, the first 28 of {@link PALETTE_100}, for 21 to 28 groups:
 * a 29th group keeps the colours of the first 28. The smallest CIEDE2000
 * difference between two neighbours in the list is 22.2, and from any
 * colour to {@link MISSING_GREY} 13.5.
 */
export const PALETTE_28 = PALETTE_100.slice(0, 28);

/** The name of a built-in categorical palette. */
export type PaletteName =
  | "tol-bright"
  | "tol-muted"
  | "okabe-ito"
  | "tableau-10"
  | "palette-20"
  | "palette-28"
  | "palette-100";

/** The built-in categorical palettes by name. */
export const PALETTES: Readonly<Record<PaletteName, readonly string[]>> = {
  "tol-bright": TOL_BRIGHT,
  "tol-muted": TOL_MUTED,
  "okabe-ito": OKABE_ITO,
  "tableau-10": TABLEAU_10,
  "palette-20": PALETTE_20,
  "palette-28": PALETTE_28,
  "palette-100": PALETTE_100,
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
  fontSize: DEFAULT_FONT_SIZE,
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
 * of 14 they are 13 px for labels, 15 px for axis and legend titles, 18 px
 * for plot titles, 14 px for subtitles, 12 px for captions and 11 px for
 * dense labels. Any other size scales each role by the same ratio, rounded
 * to a tenth of a px: at 12, labels are 11.1 px and dense labels 9.4 px. A
 * size that is not a positive number counts as 14.
 */
export function textSizes(theme: Pick<PlotomicsTheme, "fontSize">): TextSizes {
  const base =
    Number.isFinite(theme.fontSize) && theme.fontSize > 0
      ? theme.fontSize
      : DEFAULT_FONT_SIZE;
  const k = base / DEFAULT_FONT_SIZE;
  const round = (v: number) => Math.round(v * 10) / 10;
  return {
    label: round(13 * k),
    axisTitle: round(15 * k),
    title: round(18 * k),
    subtitle: round(14 * k),
    caption: round(12 * k),
    small: round(11 * k),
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
 * key given as `undefined` or `null` keeps the base value, so
 * `{ fontFamily: font }` with no font set changes nothing. A
 * `categorical` that names a built-in palette (see {@link namedPalette})
 * becomes its colours. Any other single string there names no palette and
 * gives the base palette, with a console warning.
 */
export function resolveTheme(
  partial?: Partial<PlotomicsTheme>,
  base: PlotomicsTheme = defaultTheme,
): PlotomicsTheme {
  if (!partial) return { ...base };
  const set = Object.fromEntries(
    Object.entries(partial).filter(([, v]) => v !== undefined && v !== null),
  ) as Partial<PlotomicsTheme>;
  const out = { ...base, ...set };
  const given: unknown = set.categorical;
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
