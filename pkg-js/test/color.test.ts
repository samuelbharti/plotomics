import { describe, it, expect, vi } from "vitest";
import {
  viridis,
  rdbu,
  ltc,
  ltcdiv,
  ramp,
  isDivergingRamp,
  matrixRamp,
  rgbToHex,
  categoricalColors,
  colorDomain,
} from "../src/core/color.js";
import {
  MISSING_GREY,
  OKABE_ITO,
  PALETTES,
  PALETTE_20,
  PALETTE_28,
  PALETTE_100,
  TABLEAU_10,
  TOL_BRIGHT,
  TOL_MUTED,
  defaultTheme,
  namedPalette,
  resolveTheme,
} from "../src/core/theme.js";
import {
  RAMPS,
  type RampName,
  ltc as coreLtc,
  ltcdiv as coreLtcdiv,
} from "../src/core/index.js";
import * as core from "../src/core/index.js";

const RAMP_FNS = [
  ["viridis", viridis],
  ["rdbu", rdbu],
  ["ltc", ltc],
  ["ltcdiv", ltcdiv],
] as const;

describe("plotomics/core", () => {
  it("exports ltc and ltcdiv by name, as it does viridis and rdbu", () => {
    expect(coreLtc).toBe(ltc);
    expect(coreLtcdiv).toBe(ltcdiv);
  });

  it("exports every ramp of RAMPS by name", () => {
    for (const name of Object.keys(RAMPS) as RampName[]) {
      expect(core[name], name).toBe(RAMPS[name]);
    }
  });
});

describe("ramps guard against a non-finite input", () => {
  // Regression: a NaN t indexed the stop array with NaN, handed back undefined
  // and threw on the next property read, blanking whichever view was mid
  // render. It reached the ramp whenever a caller's colour mode said
  // "continuous" one render before the numeric column arrived.
  it("returns the low stop rather than throwing", () => {
    for (const [name, fn] of RAMP_FNS) {
      expect(() => fn(Number.NaN), name).not.toThrow();
      expect(fn(Number.NaN), name).toEqual(fn(0));
      expect(fn(Number.POSITIVE_INFINITY), name).toEqual(fn(0));
      expect(fn(Number.NEGATIVE_INFINITY), name).toEqual(fn(0));
    }
  });

  it("names an unknown colormap", () => {
    expect(() => ramp("magma" as never)).toThrow(/unknown colormap "magma"/);
  });

  it("guards the string-keyed ramp() accessor too", () => {
    expect(() => ramp("ltc")(Number.NaN)).not.toThrow();
    expect(ramp("ltc")(Number.NaN)).toBe(ramp("ltc")(0));
  });
});

describe("ramps still behave normally", () => {
  it("clamps ordinary out-of-range values to the ends", () => {
    for (const [name, fn] of RAMP_FNS) {
      expect(fn(-1), name).toEqual(fn(0));
      expect(fn(2), name).toEqual(fn(1));
    }
  });

  it("moves through the ramp rather than returning one flat colour", () => {
    for (const [name, fn] of RAMP_FNS) {
      expect(rgbToHex(fn(0)), name).not.toBe(rgbToHex(fn(1)));
      expect(rgbToHex(fn(0.5)), name).not.toBe(rgbToHex(fn(0)));
    }
  });

  it("returns three channels in 0-255", () => {
    for (const [name, fn] of RAMP_FNS) {
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const c = fn(t);
        expect(c.length, name).toBe(3);
        for (const v of c) {
          expect(Number.isFinite(v), name).toBe(true);
          expect(v >= 0 && v <= 255, `${name} @ ${t}`).toBe(true);
        }
      }
    }
  });
});

describe("categoricalColors", () => {
  it("gives the six hues of the default palette, Paul Tol's bright, up to 6 categories", () => {
    expect(defaultTheme.categorical).toEqual(TOL_BRIGHT);
    expect(categoricalColors(TOL_BRIGHT, 3)).toEqual(TOL_BRIGHT.slice(0, 3));
    expect(categoricalColors(TOL_BRIGHT, 6)).toEqual(TOL_BRIGHT.slice(0, 6));
    expect(categoricalColors(undefined, 2)).toEqual(TOL_BRIGHT.slice(0, 2));
    expect(categoricalColors([], 2)).toEqual(TOL_BRIGHT.slice(0, 2));
    // Its grey is kept for missing values, so no category takes it.
    expect(TOL_BRIGHT[6]).toBe(MISSING_GREY);
    for (const n of [6, 7, 20, 28, 100]) {
      expect(categoricalColors(TOL_BRIGHT, n)).not.toContain(MISSING_GREY);
    }
  });

  it("switches to the 20-colour palette past 6, so no colour repeats", () => {
    const seven = categoricalColors(TOL_BRIGHT, 7);
    expect(seven).toEqual(PALETTE_20.slice(0, 7));
    expect(new Set(seven).size).toBe(7);
    expect(categoricalColors(undefined, 7)).toEqual(PALETTE_20.slice(0, 7));
    expect(new Set(categoricalColors(TOL_BRIGHT, 20)).size).toBe(20);
    // The default palette sent from R or Python, in lower case, counts too.
    const sent = TOL_BRIGHT.map((c) => c.toLowerCase());
    expect(categoricalColors(sent, 7)).toEqual(PALETTE_20.slice(0, 7));
  });

  it("switches to 28 colours past 20 and to 100 past 28", () => {
    expect(categoricalColors(TOL_BRIGHT, 21)).toEqual(PALETTE_28.slice(0, 21));
    expect(categoricalColors(TOL_BRIGHT, 28)).toEqual(PALETTE_28);
    expect(categoricalColors(TOL_BRIGHT, 29)).toEqual(PALETTE_100.slice(0, 29));
    // 40 clusters take 40 colours: cluster 21 no longer shares cluster 1's.
    const forty = categoricalColors(undefined, 40);
    expect(new Set(forty).size).toBe(40);
    expect(forty[20]).not.toBe(forty[0]);
    expect(new Set(categoricalColors(TOL_BRIGHT, 100)).size).toBe(100);
    // Past 100 the colours repeat.
    expect(categoricalColors(TOL_BRIGHT, 101)[100]).toBe(PALETTE_100[0]);
  });

  it("keeps Okabe-Ito, the default before 0.3.0, up to 8 and switches past it", () => {
    expect(categoricalColors(OKABE_ITO, 8)).toEqual(OKABE_ITO);
    expect(categoricalColors(OKABE_ITO, 9)).toEqual(PALETTE_20.slice(0, 9));
    const sent = OKABE_ITO.map((c) => c.toLowerCase());
    expect(categoricalColors(sent, 9)).toEqual(PALETTE_20.slice(0, 9));
    expect(categoricalColors(OKABE_ITO, 25)).toEqual(PALETTE_28.slice(0, 25));
    expect(categoricalColors(OKABE_ITO, 30)).toEqual(PALETTE_100.slice(0, 30));
  });

  it("repeats the other built-in palettes past their end, as any palette", () => {
    expect(categoricalColors(TOL_MUTED, 10)[9]).toBe(TOL_MUTED[0]);
    expect(categoricalColors(TABLEAU_10, 11)[10]).toBe(TABLEAU_10[0]);
  });

  it("uses a palette the caller set as given", () => {
    expect(categoricalColors(["#a", "#b"], 5)).toEqual([
      "#a",
      "#b",
      "#a",
      "#b",
      "#a",
    ]);
    expect(categoricalColors(["#a"], 0)).toEqual([]);
  });

  it("does not stop on a palette entry that is not text", () => {
    // R sends an NA in theme$categorical as null.
    const pal = [...OKABE_ITO.slice(0, 7), null] as unknown as string[];
    expect(categoricalColors(pal, 2)).toEqual(OKABE_ITO.slice(0, 2));
  });

  it("holds 20 distinct colours in PALETTE_20", () => {
    expect(PALETTE_20).toHaveLength(20);
    expect(new Set(PALETTE_20).size).toBe(20);
  });

  it("holds 100 distinct colours in PALETTE_100, of which PALETTE_28 is the start", () => {
    expect(PALETTE_100).toHaveLength(100);
    expect(new Set(PALETTE_100.map((c) => c.toLowerCase())).size).toBe(100);
    expect(PALETTE_28).toEqual(PALETTE_100.slice(0, 28));
  });
});

/** CIE L*a*b* of a hex colour, sRGB under D65. */
function lab(hex: string): [number, number, number] {
  const v = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  const [r, g, b] = v.map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const f = (t: number) =>
    t > (6 / 29) ** 3 ? Math.cbrt(t) : t / (3 * (6 / 29) ** 2) + 4 / 29;
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

/** The CIEDE2000 colour difference of two L*a*b* colours. */
function ciede2000(
  [l1, a1, b1]: [number, number, number],
  [l2, a2, b2]: [number, number, number],
): number {
  const rad = Math.PI / 180;
  const cb = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
  const g = 0.5 * (1 - Math.sqrt(cb ** 7 / (cb ** 7 + 25 ** 7)));
  const [p1, p2] = [(1 + g) * a1, (1 + g) * a2];
  const [c1, c2] = [Math.hypot(p1, b1), Math.hypot(p2, b2)];
  const hue = (a: number, b: number) =>
    a === 0 && b === 0 ? 0 : (Math.atan2(b, a) / rad + 360) % 360;
  const [h1, h2] = [hue(p1, b1), hue(p2, b2)];
  let dh = c1 * c2 === 0 ? 0 : h2 - h1;
  if (dh > 180) dh -= 360;
  else if (dh < -180) dh += 360;
  const dH = 2 * Math.sqrt(c1 * c2) * Math.sin((dh * rad) / 2);
  const lm = (l1 + l2) / 2;
  const cm = (c1 + c2) / 2;
  let hm = h1 + h2;
  if (c1 * c2 !== 0) {
    if (Math.abs(h1 - h2) <= 180) hm = (h1 + h2) / 2;
    else hm = (h1 + h2 + (h1 + h2 < 360 ? 360 : -360)) / 2;
  }
  const t =
    1 -
    0.17 * Math.cos((hm - 30) * rad) +
    0.24 * Math.cos(2 * hm * rad) +
    0.32 * Math.cos((3 * hm + 6) * rad) -
    0.2 * Math.cos((4 * hm - 63) * rad);
  const theta = 30 * Math.exp(-(((hm - 275) / 25) ** 2));
  const rc = 2 * Math.sqrt(cm ** 7 / (cm ** 7 + 25 ** 7));
  const sl = 1 + (0.015 * (lm - 50) ** 2) / Math.sqrt(20 + (lm - 50) ** 2);
  const sc = 1 + 0.045 * cm;
  const sh = 1 + 0.015 * cm * t;
  const rt = -Math.sin(2 * theta * rad) * rc;
  const [dl, dc, dhh] = [(l2 - l1) / sl, (c2 - c1) / sc, dH / sh];
  return Math.sqrt(dl ** 2 + dc ** 2 + dhh ** 2 + rt * dc * dhh);
}

describe("the colour sets for many groups", () => {
  it("measures CIEDE2000 as the published test pairs give it", () => {
    // Sharma, Wu and Dalal (2005), pairs 1, 2 and 7.
    expect(ciede2000([50, 2.6772, -79.7751], [50, 0, -82.7485])).toBeCloseTo(
      2.0425,
      3,
    );
    expect(ciede2000([50, 3.1571, -77.2803], [50, 0, -82.7485])).toBeCloseTo(
      2.8615,
      3,
    );
    expect(ciede2000([50, 2.5, 0], [73, 25, -18])).toBeCloseTo(27.1492, 3);
  });

  const neighbours = (pal: readonly string[]) =>
    Math.min(
      ...pal.slice(1).map((c, i) => ciede2000(lab(pal[i] as string), lab(c))),
    );
  const toGrey = (pal: readonly string[]) =>
    Math.min(...pal.map((c) => ciede2000(lab(c), lab(MISSING_GREY))));

  it("keeps neighbouring colours distinct by the documented amounts", () => {
    expect(neighbours(PALETTE_28)).toBeCloseTo(22.2, 1);
    expect(neighbours(PALETTE_100)).toBeCloseTo(10.3, 1);
  });

  it("keeps every category colour clear of the missing grey", () => {
    expect(toGrey(PALETTE_28)).toBeCloseTo(13.5, 1);
    expect(toGrey(PALETTE_100)).toBeCloseTo(11.0, 1);
    for (const pal of [TOL_BRIGHT.slice(0, 6), PALETTE_20, PALETTE_100]) {
      expect(toGrey(pal)).toBeGreaterThan(10);
    }
  });
});

describe("ramp roles", () => {
  it("names rdbu and ltcdiv as the diverging ramps", () => {
    expect(isDivergingRamp("rdbu")).toBe(true);
    expect(isDivergingRamp("ltcdiv")).toBe(true);
    expect(isDivergingRamp("viridis")).toBe(false);
    expect(isDivergingRamp("ltc")).toBe(false);
  });

  it("draws z-scores with rdbu only when no colormap is given", () => {
    expect(matrixRamp(null, true)).toBe("rdbu");
    expect(matrixRamp(undefined, true)).toBe("rdbu");
    expect(matrixRamp(null, false)).toBe("viridis");
    expect(matrixRamp("viridis", true)).toBe("viridis");
    expect(matrixRamp("ltc", false)).toBe("ltc");
  });
});

describe("colorDomain", () => {
  it("centres a diverging domain on 0 by default", () => {
    expect(colorDomain([-0.5, 1, 3.5], { diverging: true })).toEqual([
      -3.5, 3.5,
    ]);
    expect(colorDomain([2, 5, 9], { diverging: false })).toEqual([2, 9]);
  });

  it("centres a diverging domain on the given center", () => {
    expect(colorDomain([0, 1, 4], { diverging: true, center: 1 })).toEqual([
      -2, 4,
    ]);
    expect(
      colorDomain([0, 4], { diverging: true, center: 1, vmax: 3 }),
    ).toEqual([-1, 3]);
    expect(
      colorDomain([0, 4], { diverging: true, center: 1, vmin: 0 }),
    ).toEqual([0, 2]);
  });

  it("uses both ends as given, and ignores a center for a sequential ramp", () => {
    expect(
      colorDomain([0, 9], { diverging: true, center: 1, vmin: -1, vmax: 5 }),
    ).toEqual([-1, 5]);
    expect(colorDomain([2, 9], { diverging: false, center: 4 })).toEqual([
      2, 9,
    ]);
  });

  it("treats a center that is not finite as 0", () => {
    expect(
      colorDomain([-1, 3], { diverging: true, center: Number.NaN }),
    ).toEqual([-3, 3]);
  });

  it("widens a flat domain around its center", () => {
    expect(colorDomain([2, 2], { diverging: true, center: 2 })).toEqual([1, 3]);
  });
});

describe("named palettes", () => {
  it("names each built-in palette", () => {
    expect(PALETTES["tol-bright"]).toEqual(TOL_BRIGHT);
    expect(PALETTES["okabe-ito"]).toEqual(OKABE_ITO);
    expect(PALETTES["tol-muted"]).toEqual(TOL_MUTED);
    expect(PALETTES["tableau-10"]).toEqual(TABLEAU_10);
    expect(PALETTES["palette-20"]).toEqual(PALETTE_20);
    expect(PALETTES["palette-28"]).toEqual(PALETTE_28);
    expect(PALETTES["palette-100"]).toEqual(PALETTE_100);
    expect(namedPalette("Palette 100")).toEqual(PALETTE_100);
  });

  it("reads a name without case, with spaces or underscores, or in an array of one", () => {
    expect(namedPalette("okabe-ito")).toEqual(OKABE_ITO);
    expect(namedPalette("Okabe_Ito")).toEqual(OKABE_ITO);
    expect(namedPalette(" Tol Bright ")).toEqual(TOL_BRIGHT);
    // R sends a single string as an array of one.
    expect(namedPalette(["tableau-10"])).toEqual(TABLEAU_10);
    expect(namedPalette("viridis")).toBeNull();
    expect(namedPalette(["#ff0000"])).toBeNull();
    expect(namedPalette(OKABE_ITO)).toBeNull();
    // A copy, so a plot that changes it leaves the palette as it is.
    const copy = namedPalette("okabe-ito") as string[];
    copy[0] = "#000000";
    expect(OKABE_ITO[0]).toBe("#0072B2");
  });

  it("turns a palette name in a theme into its colours", () => {
    expect(
      resolveTheme({ categorical: "okabe-ito" as never }).categorical,
    ).toEqual(OKABE_ITO);
    expect(resolveTheme({ categorical: ["tol-muted"] }).categorical).toEqual(
      TOL_MUTED,
    );
    // Colours stay as given.
    expect(resolveTheme({ categorical: ["#ff0000"] }).categorical).toEqual([
      "#ff0000",
    ]);
  });

  it("keeps the base value for a key given as undefined or null", () => {
    const theme = resolveTheme({
      fontFamily: undefined,
      fontSize: null as never,
      categorical: undefined,
      background: "#101010",
    });
    expect(theme.fontFamily).toBe(defaultTheme.fontFamily);
    expect(theme.fontSize).toBe(defaultTheme.fontSize);
    expect(theme.categorical).toEqual(defaultTheme.categorical);
    expect(theme.background).toBe("#101010");
    // Over a base other than the default too.
    const base = { ...defaultTheme, fontSize: 20 };
    expect(resolveTheme({ fontSize: undefined }, base).fontSize).toBe(20);
  });

  it("gives the default palette, with a warning, for a name it does not know", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(
      resolveTheme({ categorical: "rainbow" as never }).categorical,
    ).toEqual(TOL_BRIGHT);
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0]?.[0])).toContain("rainbow");
    warn.mockRestore();
  });
});
