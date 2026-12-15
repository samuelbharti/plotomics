/**
 * The colours of variant and alteration classes, shared by the oncoplot
 * and the lollipop, so a class has one colour in both. The classes that
 * MAF files, variant annotations and copy-number calls name take fixed
 * colours (see {@link fixedClassColor}); other classes take spare colours
 * that no fixed colour is close to (see {@link spareClassColors}).
 */
import { categoricalColors } from "./color.js";
import { OKABE_ITO, PALETTE_20 } from "./theme.js";

/** The colour of Multi-hit, a gene and sample altered in two or more ways. */
const MULTI_HIT_COLOR = "#3A3A3A";
/**
 * Fixed colours for the alteration classes that MAF files, variant
 * annotations and copy-number calls name, keyed by {@link classKey}. Such a
 * class keeps its colour from plot to plot, whatever the other classes are.
 */
const CLASS_COLOR_NAMES: [string, string[]][] = [
  ["#009E73", ["missense mutation", "missense", "missense variant"]],
  [
    "#D55E00",
    [
      "nonsense mutation",
      "nonsense",
      "stop gained",
      "truncating",
      "truncating mutation",
    ],
  ],
  [
    "#6A3D9A",
    [
      "frame shift del",
      "frameshift del",
      "frame shift deletion",
      "frameshift deletion",
      "frame shift",
      "frameshift",
      "frameshift variant",
    ],
  ],
  [
    "#CAB2D6",
    [
      "frame shift ins",
      "frameshift ins",
      "frame shift insertion",
      "frameshift insertion",
    ],
  ],
  [
    "#E69F00",
    [
      "splice site",
      "splice",
      "splice region",
      "splice site variant",
      "splice region variant",
      "splice acceptor variant",
      "splice donor variant",
    ],
  ],
  [
    "#8C510A",
    [
      "in frame del",
      "inframe del",
      "in frame deletion",
      "inframe deletion",
      "in frame",
      "inframe",
      "in frame indel",
      "inframe indel",
    ],
  ],
  [
    "#BF812D",
    ["in frame ins", "inframe ins", "in frame insertion", "inframe insertion"],
  ],
  ["#CC79A7", ["nonstop mutation", "nonstop", "stop lost"]],
  ["#56B4E9", ["translation start site", "start lost"]],
  [MULTI_HIT_COLOR, ["multi hit"]],
  ["#B2182B", ["amplification", "amp", "amplified"]],
  ["#F4A582", ["gain"]],
  [
    "#2166AC",
    ["deep deletion", "deletion", "del", "homdel", "homozygous deletion"],
  ],
  ["#92C5DE", ["shallow deletion", "loss", "hetloss"]],
  ["#E7298A", ["fusion", "structural variant", "sv"]],
  // The classes of a MAF that change no protein, as an unfiltered MAF has
  // them, and their names in variant annotations.
  ["#7F7F7F", ["silent", "synonymous", "synonymous variant"]],
  [
    "#01665E",
    ["3'utr", "3' utr", "3 prime utr", "3 prime utr variant", "3utr"],
  ],
  [
    "#4FB3A6",
    ["5'utr", "5' utr", "5 prime utr", "5 prime utr variant", "5utr"],
  ],
  ["#B2DF8A", ["intron", "intronic", "intron variant"]],
  ["#FFD92F", ["rna", "non coding transcript exon variant"]],
  ["#7570B3", ["igr", "intergenic", "intergenic region", "intergenic variant"]],
  ["#73731F", ["3'flank", "3' flank", "downstream gene variant"]],
  ["#B5B55A", ["5'flank", "5' flank", "upstream gene variant"]],
];
const CLASS_COLORS = new Map<string, string>(
  CLASS_COLOR_NAMES.flatMap(([color, names]) =>
    names.map((n): [string, string] => [n, color]),
  ),
);
/**
 * A class name as {@link fixedClassColor} looks it up: in lower case, with
 * each run of spaces, underscores and hyphens read as one space. So
 * "Missense_Mutation", "missense mutation" and "Missense-Mutation" match.
 */
export function classKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[\s_-]+/g, " ")
    .trim();
}

/**
 * The fixed colour of a common alteration class, such as "Missense_Mutation",
 * "Frame_Shift_Del", "Amplification" or "Multi-hit", and undefined for any
 * other class.
 */
export function fixedClassColor(
  name: string | null | undefined,
): string | undefined {
  return typeof name === "string"
    ? CLASS_COLORS.get(classKey(name))
    : undefined;
}

/** Whether a class is Multi-hit, in any spelling, such as "Multi_Hit". */
function isMultiHit(name: string | null | undefined): boolean {
  return typeof name === "string" && classKey(name) === "multi hit";
}

/** A hex colour as OKLab, or null for any other value. */
function oklab(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim())?.[1];
  if (!m) return null;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const s = Number.parseInt(m.slice(i, i + 2), 16) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const mm = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * mm - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * mm + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * mm - 0.808675766 * s,
  ];
}

/**
 * How different two hex colours look: the distance between them in OKLab,
 * where 0.02 is about the least difference people see. Infinity when
 * either is not a six-digit hex colour.
 */
export function colorDistance(a: string, b: string): number {
  const p = oklab(a);
  const q = oklab(b);
  if (!p || !q) return Number.POSITIVE_INFINITY;
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

/**
 * Two class colours closer than this read as one colour. The closest two
 * fixed colours, the vermillion of nonsense mutations and the tan of
 * in-frame insertions, differ by this much.
 */
const NEAR_COLOR = 0.08;

let spareColors: string[] | null = null;
/**
 * The colours for classes with no fixed colour, in the order they take
 * them: those of Okabe-Ito and then of PALETTE_20 at least NEAR_COLOR from
 * every fixed colour and from each other first, and then the others but
 * the fixed colours themselves, so a class past the distinct ones takes a
 * colour close to another before any colour repeats.
 */
export function spareClassColors(): string[] {
  if (spareColors) return [...spareColors];
  const fixed = CLASS_COLOR_NAMES.map(([color]) => color);
  const far: string[] = [];
  const near: string[] = [];
  for (const c of [...OKABE_ITO, ...PALETTE_20]) {
    if (fixed.some((f) => f.toLowerCase() === c.toLowerCase())) continue;
    const clear = [...fixed, ...far].every(
      (f) => colorDistance(c, f) >= NEAR_COLOR,
    );
    (clear ? far : near).push(c);
  }
  spareColors = [...far, ...near];
  return [...spareColors];
}

/**
 * Colours for the alteration classes, when the data gives none.
 *
 * With no `palette`, each common class (see {@link fixedClassColor}) takes its
 * fixed colour, so it keeps it from plot to plot. Every other class, and a
 * second class with the same fixed colour, takes the next spare colour (see
 * {@link spareClassColors}), which no fixed colour is close to.
 *
 * A `palette`, the theme's `categorical`, goes to the classes in order.
 * "Multi-hit", in any spelling, such as "Multi_Hit", is then dark
 * grey and takes no colour of it.
 */
export function defaultClassColors(
  classes: readonly (string | null)[],
  palette?: readonly string[],
): string[] {
  if (palette?.length) {
    const pal = categoricalColors(
      palette,
      classes.filter((c) => !isMultiHit(c)).length,
    );
    let k = 0;
    return classes.map((c) =>
      isMultiHit(c) ? MULTI_HIT_COLOR : (pal[k++] as string),
    );
  }
  const spare = spareClassColors();
  const used = new Set<string>();
  let k = 0;
  return classes.map((c) => {
    const color = fixedClassColor(c);
    if (color && !used.has(color)) {
      used.add(color);
      return color;
    }
    return spare[k++ % spare.length] as string;
  });
}
