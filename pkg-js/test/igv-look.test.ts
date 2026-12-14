import { describe, expect, it } from "vitest";
import {
  chromeColor,
  dressBrowser,
  dressTrack,
  featureColor,
  featureMargin,
  ideogramColor,
  igvLook,
  igvStyleSheet,
  parseColor,
  restyleContext,
  themeFont,
  trackLabelSVG,
  withLookDefaults,
} from "../src/components/igv-look.js";
import { defaultTheme } from "../src/core/index.js";

const look = igvLook(defaultTheme);

/** A drawing context that records what is set on it and drawn with it. */
function recorder() {
  const log: string[] = [];
  const ctx = {
    fillStyle: "#000000" as unknown,
    strokeStyle: "#000000" as unknown,
    font: "10px sans-serif",
    lineWidth: 1,
    saved: 0,
    save() {
      this.saved += 1;
      log.push("save");
    },
    restore() {
      this.saved -= 1;
      log.push("restore");
    },
    fillText(text: string) {
      log.push(`text ${text} ${String(this.fillStyle)} ${this.font}`);
    },
    stroke() {
      log.push(`stroke ${String(this.strokeStyle)}`);
    },
    fillRect() {
      log.push(`fill ${String(this.fillStyle)}`);
    },
  };
  return { ctx, log };
}

describe("igv look colours", () => {
  it("reads hex, rgb, rgba and named colours", () => {
    expect(parseColor("#fff")).toEqual([255, 255, 255, 1]);
    expect(parseColor("#0E7175")).toEqual([14, 113, 117, 1]);
    expect(parseColor("rgb(0, 0, 150)")).toEqual([0, 0, 150, 1]);
    expect(parseColor("rgba(0,0,150,0.5)")).toEqual([0, 0, 150, 0.5]);
    expect(parseColor("black")).toEqual([0, 0, 0, 1]);
    expect(parseColor("hsl(10, 50%, 50%)")).toBeNull();
    expect(parseColor("rgb(1,2)")).toBeNull();
  });

  it("turns the black of rulers and axes into the muted text and a line grey", () => {
    expect(chromeColor("black", "fill", look)).toBe(look.text);
    expect(chromeColor("rgb(68,68,68)", "fill", look)).toBe(look.text);
    expect(chromeColor("#000000", "stroke", look)).toBe(look.line);
    expect(chromeColor("red", "stroke", look)).toBe(look.mark);
    // White grounds, light greys and colours of the data stay.
    expect(chromeColor("white", "fill", look)).toBe("white");
    expect(chromeColor("rgb(230,230,230)", "fill", look)).toBe(
      "rgb(230,230,230)",
    );
    expect(chromeColor("#0E7175", "fill", look)).toBe("#0E7175");
    // The line grey is lighter than the text.
    const text = parseColor(look.text) as number[];
    const line = parseColor(look.line) as number[];
    expect(line[0]).toBeGreaterThan(text[0] as number);
  });

  it("keeps the order of the cytoband stains on a lighter scale", () => {
    const shade = (s: number) =>
      (parseColor(ideogramColor(`rgb(${s},${s},${s})`, "fill", look)) ?? [
        Number.NaN,
      ])[0] as number;
    const stains = [0, 57, 115, 172, 230, 255].map(shade);
    for (let i = 1; i < stains.length; i++) {
      expect(stains[i]).toBeGreaterThan(stains[i - 1] as number);
    }
    // The darkest stain is no longer black, and white stays white.
    expect(stains[0]).toBeGreaterThan(90);
    expect(stains[5]).toBe(255);
    // Centromere, outline and the box over the view lose their red and black.
    expect(ideogramColor("rgb(150, 0, 0)", "fill", look)).toBe(look.line);
    expect(ideogramColor("rgb(150, 10, 10)", "stroke", look)).toBe(look.line);
    expect(ideogramColor("rgb(41,41,41)", "stroke", look)).toBe(look.line);
    expect(ideogramColor("red", "stroke", look)).toBe(look.mark);
  });

  it("gives features in the default navy the first theme colour", () => {
    const theme = parseColor(defaultTheme.categorical[0] as string) as number[];
    expect(parseColor(featureColor("rgb(0,0,150)", look) as string)).toEqual(
      theme,
    );
    // The alpha igv.js adds for a score stays.
    expect(featureColor("rgba(0,0,150,0.4)", look)).toBe(
      `rgba(${theme[0]},${theme[1]},${theme[2]},0.4)`,
    );
    expect(featureColor("rgb(200,0,0)", look)).toBe("rgb(200,0,0)");
    expect(featureColor(undefined, look)).toBeUndefined();
  });

  it("sets the family of a font and keeps its size and weight", () => {
    expect(themeFont("normal 10px Arial", "Inter, sans-serif")).toBe(
      "normal 10px Inter, sans-serif",
    );
    expect(themeFont("bold 12px/1.2 'Open Sans'", "Inter")).toBe(
      "bold 12px/1.2 Inter",
    );
    expect(themeFont("10px sans-serif", "Inter")).toBe("10px Inter");
    expect(themeFont("small-caps", "Inter")).toBe("small-caps");
  });

  it("raises a size in px under the least size to it", () => {
    expect(themeFont("normal 10px Arial", "Inter", 11)).toBe(
      "normal 11px Inter",
    );
    expect(themeFont("bold 12px Arial", "Inter", 11)).toBe("bold 12px Inter");
    expect(themeFont("0.8em Arial", "Inter", 11)).toBe("0.8em Inter");
  });

  it("styles track names without a box, in the muted colour and font", () => {
    const css = igvStyleSheet(look);
    expect(css).toMatch(/\.igv-track-label\{border:none;/);
    expect(css).toContain(`color:${look.text}`);
    expect(css).toContain(`font-family:${defaultTheme.fontFamily}`);
  });
});

describe("igv look on a context", () => {
  it("restyles what is set on a context and runs methods on the context", () => {
    const { ctx, log } = recorder();
    const proxy = restyleContext(ctx, {
      fill: () => "#111111",
      font: (f) => `${f}!`,
    });
    proxy.fillStyle = "black";
    proxy.strokeStyle = "black";
    proxy.font = "10px a";
    proxy.lineWidth = 3;
    proxy.fillText("x");
    expect(ctx.fillStyle).toBe("#111111");
    expect(ctx.strokeStyle).toBe("black");
    expect(ctx.font).toBe("10px a!");
    expect(ctx.lineWidth).toBe(3);
    expect(log).toEqual(["text x #111111 10px a!"]);
  });

  it("draws the ruler in the muted text colour and theme font, once dressed", () => {
    const { ctx, log } = recorder();
    const ruler = {
      id: "ruler",
      draw(options: { context: typeof ctx }) {
        const c = options.context;
        c.fillText("1 kb");
        c.stroke();
        c.strokeStyle = "black";
        c.stroke();
      },
    };
    dressTrack(ruler, look);
    dressTrack(ruler, look);
    const options = { context: ctx };
    ruler.draw(options);
    expect(log).toEqual([
      "save",
      `text 1 kb ${look.text} ${look.labelSize}px ${defaultTheme.fontFamily}`,
      `stroke ${look.line}`,
      `stroke ${look.line}`,
      "restore",
    ]);
    // The options object gets its own context back, and the state is restored.
    expect(options.context).toBe(ctx);
    expect(ctx.saved).toBe(0);
  });

  it("draws no ideogram when the chromosome has no cytobands", () => {
    let drawn = 0;
    const ideogram = {
      id: "ideogram",
      draw(_options?: unknown) {
        drawn += 1;
      },
    };
    dressTrack(ideogram, look);
    const { ctx } = recorder();
    ideogram.draw({ context: ctx, features: undefined } as never);
    ideogram.draw({ context: ctx, features: [] } as never);
    expect(drawn).toBe(0);
    ideogram.draw({ context: ctx, features: [{ start: 0, end: 10 }] } as never);
    expect(drawn).toBe(1);
  });

  it("strokes the ideogram outline in the line grey from the start", () => {
    const { ctx, log } = recorder();
    const ideogram = {
      id: "ideogram",
      draw(options: { context: typeof ctx }) {
        options.context.stroke();
        options.context.fillStyle = "rgb(150, 0, 0)";
        options.context.fillRect();
      },
    };
    dressTrack(ideogram, look);
    ideogram.draw({ context: ctx, features: [{}] } as never);
    expect(log).toContain(`stroke ${look.line}`);
    expect(log).toContain(`fill ${look.line}`);
  });

  it("wraps an axis igv.js hands out through a getter", () => {
    const seen: unknown[] = [];
    class Wig {
      graphType = "bar";
      _paint = (ctx: { fillStyle: unknown }) => {
        ctx.fillStyle = "black";
        seen.push(ctx.fillStyle);
      };
      get paintAxis() {
        return this.graphType === "heatmap" ? () => undefined : this._paint;
      }
    }
    const track = new Wig();
    // A plain assignment throws here, as the getter has no setter.
    expect(() => dressTrack(track, look)).not.toThrow();
    const { ctx } = recorder();
    (track.paintAxis as (c: unknown) => void)(ctx);
    expect(seen).toEqual([look.text]);
    // The getter is read at each call, so a heatmap still draws no axis.
    track.graphType = "heatmap";
    (track.paintAxis as (c: unknown) => void)(ctx);
    expect(seen).toHaveLength(1);
  });

  it("gives feature tracks the theme colour and font", () => {
    const { ctx, log } = recorder();
    const track = {
      type: "annotation",
      color: undefined as string | undefined,
      getColorForFeature(this: { color?: string }) {
        return this.color ?? "rgb(0,0,150)";
      },
      draw(options: { context: typeof ctx }) {
        options.context.fillText("geneA");
      },
    };
    dressTrack(track, look);
    expect(parseColor(track.getColorForFeature.call(track) as string)).toEqual(
      parseColor(look.feature),
    );
    track.color = "#E69F00";
    expect(track.getColorForFeature.call(track)).toBe("#E69F00");
    track.draw({ context: ctx });
    // igv.js names features at 10 px; the theme raises them to its small
    // size.
    expect(look.smallSize).toBe(11);
    expect(log).toContain(
      `text geneA #000000 ${look.smallSize}px ${defaultTheme.fontFamily}`,
    );
  });
});

describe("igv feature track margin", () => {
  const feature = (config: Record<string, unknown>) => ({
    type: "annotation",
    margin: 10,
    config,
    getColorForFeature: () => "rgb(0,0,150)",
  });

  it("starts the features under the track name", () => {
    // Before the fix the first row of features started 10 px down, under
    // the track name igv.js sets 8 px down in a line 1.4 times its size.
    const track = feature({ name: "genes" });
    dressTrack(track, look);
    expect(track.margin).toBe(featureMargin(look));
    expect(track.margin).toBeGreaterThanOrEqual(8 + 1.4 * look.labelSize);
  });

  it("keeps a margin the config sets", () => {
    const track = feature({ name: "genes", margin: 4 });
    track.margin = 4;
    dressTrack(track, look);
    expect(track.margin).toBe(4);
  });

  it("reads the height of a dressed track again", () => {
    let checked = 0;
    const browser = {
      trackViews: [
        {
          track: feature({}),
          viewports: [],
          checkContentHeight: () => {
            checked += 1;
          },
        },
      ],
      addTrack: async (t: unknown) => t,
    };
    dressBrowser(browser, look);
    expect(checked).toBe(1);
  });
});

describe("igv look on a browser", () => {
  it("dresses a track added later before igv.js adds it", async () => {
    const order: string[] = [];
    const later = {
      type: "annotation",
      getColorForFeature: () => "rgb(0,0,150)",
    };
    const browser = {
      trackViews: [] as { track: unknown; viewports: unknown[] }[],
      async addTrack(track: typeof later) {
        order.push(String(track.getColorForFeature()));
        return track;
      },
    };
    dressBrowser(browser, look);
    dressBrowser(browser, look);
    await browser.addTrack(later);
    expect(order).toHaveLength(1);
    expect(parseColor(order[0] as string)).toEqual(parseColor(look.feature));
  });

  it("draws track names into the SVG with no box", () => {
    const calls: string[] = [];
    const svg = {
      fillStyle: "" as unknown,
      font: "",
      saveWithTranslationAndClipRect: (id: string) => calls.push(`clip ${id}`),
      fillRect: () => calls.push(`rect ${String(svg.fillStyle)}`),
      fillText: (text: string) =>
        calls.push(`text ${text} ${String(svg.fillStyle)} ${svg.font}`),
      strokeRect: () => calls.push("box"),
      restore: () => calls.push("restore"),
    };
    const port = {
      trackLabelElement: { textContent: "genes" },
      trackView: { track: { name: "genes" } },
      renderTrackLabelSVG: (..._args: unknown[]) => calls.push("igv label"),
    };
    dressBrowser({ trackViews: [{ track: {}, viewports: [port] }] }, look);
    port.renderTrackLabelSVG.call(port, svg as never, 0, 0, 40, 16);
    expect(calls).not.toContain("igv label");
    expect(calls).not.toContain("box");
    expect(calls).toContain(
      `text genes ${look.text} ${look.labelSize}px ${defaultTheme.fontFamily}`,
    );
    expect(calls[0]).toMatch(/^clip genes_track_label_/);
  });
});

describe("igv look config", () => {
  const reference = { id: "tiny", fastaURL: "tiny.fa" };

  it("hides the ideogram of a reference with no cytoband file", () => {
    expect(withLookDefaults({ reference }).showIdeogram).toBe(false);
    expect(
      withLookDefaults({ genome: JSON.stringify(reference) }).showIdeogram,
    ).toBe(false);
  });

  it("keeps the ideogram of a genome with cytobands or set by the config", () => {
    const withBands = { reference: { ...reference, cytobandURL: "c.txt" } };
    expect(withLookDefaults(withBands)).toBe(withBands);
    expect(withLookDefaults({ genome: "hg38" }).showIdeogram).toBeUndefined();
    expect(
      withLookDefaults({ reference, showIdeogram: true }).showIdeogram,
    ).toBe(true);
    expect(withLookDefaults({}).showIdeogram).toBeUndefined();
  });
});
