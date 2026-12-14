import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type IgvOptions, createIgv } from "../../src/components/igv.js";
import { type PlotomicsInstance, defaultTheme } from "../../src/core/index.js";
import { mountPoint, trackRequests } from "./helpers.js";

// A 1,200 base synthetic sequence, served by the test server.
const fastaURL = new URL("./fixtures/tiny.fa", import.meta.url).href;
const bedURL = new URL("./fixtures/tiny.bed", import.meta.url).href;
const cytobandURL = new URL("./fixtures/tiny-cytobands.txt", import.meta.url)
  .href;

/** How often a word appears in the browser's SVG export (0 before it is live). */
function countInSvg(instance: PlotomicsInstance<IgvOptions>, word: string) {
  const svg = instance.exportSVG?.() ?? "";
  return svg.split(word).length - 1;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Elements matching `selector` in an element and in igv's shadow roots. */
function find(el: HTMLElement, selector: string): Element[] {
  const out = Array.from(el.querySelectorAll(selector));
  for (const node of Array.from(el.querySelectorAll("*"))) {
    if (node.shadowRoot) {
      out.push(...Array.from(node.shadowRoot.querySelectorAll(selector)));
    }
  }
  return out;
}

/** How many track labels read `name`. */
function labelled(el: HTMLElement, name: string): number {
  return find(el, ".igv-track-label").filter(
    (n) => n.textContent?.trim() === name,
  ).length;
}

// igv.js asks igv.org for its genome list when a browser starts, and for a
// locus lookup when no locus is given. These two settings turn both off, so
// the test does not depend on that host.
const config = {
  reference: { id: "tiny", name: "tiny", fastaURL, indexed: false },
  loadDefaultGenomes: false,
  locus: "chrT:1-1200",
};

describe("igv component in a browser", () => {
  let requests: ReturnType<typeof trackRequests>;
  let instance: PlotomicsInstance<IgvOptions> | undefined;

  beforeEach(() => {
    requests = trackRequests();
    instance = undefined;
  });

  afterEach(() => {
    // destroy() is idempotent, and runs here so that a failed test does not
    // leave an igv browser behind for the next one.
    instance?.destroy();
    requests.restore();
    document.body.replaceChildren();
  });

  it("creates a browser on a local reference and exports SVG", async () => {
    const el = mountPoint();
    instance = createIgv(el, { options: { config } });
    const live = instance;

    // exportSVG returns null until the browser is live, and the factory only
    // logs a failed createBrowser. An SVG string proves that igv.js loaded
    // and built its view.
    await expect
      .poll(() => live.exportSVG?.() ?? null, {
        timeout: 30_000,
        interval: 250,
      })
      .toContain("<svg");

    expect(requests.external()).toEqual([]);

    live.destroy();
    expect(el.childElementCount).toBe(0);
  });

  it("loads a track set before the browser is ready, once", async () => {
    const el = mountPoint();
    instance = createIgv(el, { options: { config } });
    const live = instance;
    const track = () => ({
      name: "beds",
      url: bedURL,
      format: "bed",
      type: "annotation",
    });
    // Before createBrowser resolves.
    live.setOptions({ tracks: [track()] });
    await expect
      .poll(() => countInSvg(live, "beds"), { timeout: 30_000, interval: 250 })
      .toBeGreaterThan(0);
    await wait(500);
    const once = countInSvg(live, "beds");
    // Python sends a freshly decoded copy of the same track with each change.
    live.setOptions({ tracks: [track()], locus: "chrT:50-600" });
    live.setOptions({ tracks: [track()], locus: "chrT:60-700" });
    await wait(1500);
    expect(countInSvg(live, "beds")).toBe(once);
  });

  it("builds a new browser when the config changes", async () => {
    const el = mountPoint();
    instance = createIgv(el, { options: { config } });
    const live = instance;
    await expect
      .poll(() => live.exportSVG?.() ?? null, {
        timeout: 30_000,
        interval: 250,
      })
      .toContain("<svg");
    live.setOptions({
      config: {
        ...config,
        tracks: [
          { name: "second", url: bedURL, format: "bed", type: "annotation" },
        ],
      },
    });
    await expect
      .poll(() => countInSvg(live, "second"), {
        timeout: 30_000,
        interval: 250,
      })
      .toBeGreaterThan(0);
    // One browser in the element, not the old one next to the new one. igv
    // draws inside a shadow root, which `find` looks into.
    expect(find(el, ".igv-navbar").length).toBe(1);
  });

  it("loads a track with no type once", async () => {
    const el = mountPoint();
    // igv.js fills in the type and the order of a track in the config it is
    // given; before the fix that changed the key, and the track loaded again.
    const genome = JSON.stringify(config.reference);
    instance = createIgv(el, {
      options: {
        genome,
        locus: "chrT:1-1200",
        tracks: [{ name: "beds", url: bedURL, format: "bed" }],
      },
    });
    await expect
      .poll(() => labelled(el, "beds"), { timeout: 30_000, interval: 250 })
      .toBeGreaterThan(0);
    await wait(1500);
    expect(labelled(el, "beds")).toBe(1);
  });

  it("keeps a config browser when only the locus changes", async () => {
    const el = mountPoint();
    // Python sends the whole options, freshly decoded, with each change.
    const options = () => ({
      config: {
        ...config,
        tracks: [{ name: "beds", url: bedURL, format: "bed" }],
      },
    });
    instance = createIgv(el, { options: options() });
    const live = instance;
    await expect
      .poll(() => labelled(el, "beds"), { timeout: 30_000, interval: 250 })
      .toBeGreaterThan(0);
    // igv draws in a shadow root on its host; a new browser is a new
    // container there.
    const view = find(el, ".igv-container")[0];
    expect(view).toBeTruthy();
    live.setOptions({ ...options(), locus: "chrT:50-600" });
    live.setOptions({ ...options(), locus: "chrT:60-700" });
    await wait(1500);
    // Before the fix igv.js wrote into the stored config, which then no
    // longer matched the next copy, so each change built a new browser.
    expect(find(el, ".igv-container")).toEqual([view]);
    expect(labelled(el, "beds")).toBe(1);
  });
});

describe("igv component export and failure", () => {
  let instance: PlotomicsInstance<IgvOptions> | undefined;

  afterEach(() => {
    instance?.destroy();
    document.body.replaceChildren();
  });

  it("exports a PNG of the live browser, with the padding around it", async () => {
    const el = mountPoint();
    instance = createIgv(el, { options: { config } });
    const live = instance;
    await expect
      .poll(() => live.exportSVG?.() ?? null, {
        timeout: 30_000,
        interval: 250,
      })
      .toContain("<svg");
    const padded = new DOMParser().parseFromString(
      live.exportSVG?.() ?? "",
      "image/svg+xml",
    ).documentElement;
    const w = Number.parseFloat(padded.getAttribute("width") ?? "");
    const h = Number.parseFloat(padded.getAttribute("height") ?? "");
    // Before the fix igv had no PNG export.
    const blob = await live.exportPNG?.(1);
    expect(blob?.type).toBe("image/png");
    const bmp = await createImageBitmap(blob as Blob);
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    expect(bmp.width).toBe(Math.round(w * ratio));
    expect(bmp.height).toBe(Math.round(h * ratio));
    // The view is drawn: a good part of the image is not the background.
    const c = document.createElement("canvas");
    c.width = bmp.width;
    c.height = bmp.height;
    const ctx = c.getContext("2d") as CanvasRenderingContext2D;
    ctx.drawImage(bmp, 0, 0);
    const px = ctx.getImageData(0, 0, c.width, c.height).data;
    let inked = 0;
    for (let i = 0; i < px.length; i += 4) {
      if ((px[i] as number) < 200 || (px[i + 2] as number) < 200) inked += 1;
    }
    expect(inked).toBeGreaterThan(100);
    // The padding stays the background.
    const corner = ctx.getImageData(1, 1, 1, 1).data;
    expect(Array.from(corner.slice(0, 3))).toEqual([255, 255, 255]);
  });

  it("puts a message in place of a browser igv.js cannot start", async () => {
    const el = mountPoint();
    instance = createIgv(el, {
      options: {
        config: {
          reference: { id: "none", name: "none" },
          loadDefaultGenomes: false,
        },
      },
    });
    const live = instance;
    // Before the fix igv's spinner kept turning, with no word of the reason.
    await expect
      .poll(() => el.querySelector('[role="alert"]')?.textContent ?? "", {
        timeout: 30_000,
        interval: 250,
      })
      .toContain("IGV could not start");
    expect(live.exportSVG?.()).toBeNull();
    // Before the fix the message sat inside the element igv.js draws in,
    // which shows none of its own children, so it never showed.
    const note = el.querySelector('[role="alert"]') as HTMLElement;
    expect(note.getBoundingClientRect().height).toBeGreaterThan(0);
  });

  it("shows a note and hides the browser when no genome is loaded", async () => {
    const requests = trackRequests();
    try {
      const el = mountPoint();
      instance = createIgv(el, {
        options: { genome: null, config: { loadDefaultGenomes: false } },
      });
      const live = instance;
      // Before the fix igv's navigation bar showed over an empty view, with
      // its spinner turning.
      await expect
        .poll(() => el.querySelector('[role="status"]')?.textContent ?? "", {
          timeout: 30_000,
          interval: 250,
        })
        .toBe("No genome loaded");
      const note = el.querySelector('[role="status"]') as HTMLElement;
      expect(note.getBoundingClientRect().height).toBeGreaterThan(0);
      const host = el.firstElementChild as HTMLElement;
      expect(getComputedStyle(host).display).toBe("none");
      expect(live.exportSVG?.()).toBeNull();
      expect(await live.exportPNG?.(1)).toBeNull();
      expect(requests.external()).toEqual([]);
    } finally {
      requests.restore();
    }
  });
});

/** A CSS colour as the browser writes it, to compare colours. */
function cssColor(value: string): string {
  const probe = document.createElement("div");
  probe.style.color = value;
  document.body.appendChild(probe);
  const out = getComputedStyle(probe).color;
  probe.remove();
  return out;
}

/** The SVG export of a live browser, parsed. */
function exported(instance: PlotomicsInstance<IgvOptions>): Document {
  return new DOMParser().parseFromString(
    instance.exportSVG?.() ?? "",
    "image/svg+xml",
  );
}

describe("igv component look", () => {
  let instance: PlotomicsInstance<IgvOptions> | undefined;

  afterEach(() => {
    instance?.destroy();
    document.body.replaceChildren();
  });

  it("shows track names without boxes, in the muted theme colour", async () => {
    const el = mountPoint();
    instance = createIgv(el, {
      options: {
        config: {
          ...config,
          tracks: [{ name: "beds", url: bedURL, format: "bed" }],
        },
      },
    });
    await expect
      .poll(() => labelled(el, "beds"), { timeout: 30_000, interval: 250 })
      .toBeGreaterThan(0);
    const label = find(el, ".igv-track-label").find(
      (n) => n.textContent?.trim() === "beds",
    ) as HTMLElement;
    const style = getComputedStyle(label);
    // Before the fix igv.js drew a dark box around each name.
    expect(style.borderTopStyle).toBe("none");
    expect(style.color).toBe(cssColor(defaultTheme.muted));
    expect(style.fontFamily).toBe(
      (() => {
        const probe = document.createElement("div");
        probe.style.fontFamily = defaultTheme.fontFamily;
        return probe.style.fontFamily;
      })(),
    );
  });

  it("starts the features of a track under its name", async () => {
    const el = mountPoint();
    instance = createIgv(el, {
      options: {
        config: {
          ...config,
          locus: "chrT:90-400",
          tracks: [{ name: "beds", url: bedURL, format: "bed" }],
        },
      },
    });
    await expect
      .poll(() => labelled(el, "beds"), { timeout: 30_000, interval: 250 })
      .toBeGreaterThan(0);
    await wait(800);
    const label = find(el, ".igv-track-label").find(
      (n) => n.textContent?.trim() === "beds",
    ) as HTMLElement;
    const port = label.closest(".igv-viewport") as HTMLElement;
    const canvas = port.querySelector("canvas") as HTMLCanvasElement;
    const box = canvas.getBoundingClientRect();
    const scale = canvas.height / box.height;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const [tr, tg, tb] = (
      cssColor(defaultTheme.categorical[0] as string).match(/\d+/g) ?? []
    ).map(Number) as number[];
    // The top row of the feature, in the theme colour, in css px.
    let top = Number.POSITIVE_INFINITY;
    for (let i = 0; i < px.length; i += 4) {
      const [r, g, b, a] = [px[i], px[i + 1], px[i + 2], px[i + 3]] as number[];
      if (a < 200) continue;
      if (Math.abs(r - tr) + Math.abs(g - tg) + Math.abs(b - tb) > 30) continue;
      top = Math.min(top, Math.floor(i / 4 / canvas.width) / scale);
    }
    expect(Number.isFinite(top)).toBe(true);
    // Under the bottom of the name, where igv.js draws it over the feature.
    const name = label.getBoundingClientRect();
    expect(box.top + top).toBeGreaterThanOrEqual(name.bottom);
  });

  it("exports names, ruler and features in the theme colours", async () => {
    const el = mountPoint();
    instance = createIgv(el, {
      options: {
        config: {
          ...config,
          tracks: [{ name: "beds", url: bedURL, format: "bed" }],
        },
      },
    });
    const live = instance;
    await expect
      .poll(() => countInSvg(live, "beds"), { timeout: 30_000, interval: 250 })
      .toBeGreaterThan(0);
    // A track added once the browser is live takes the look too.
    live.setOptions({
      tracks: [{ name: "later", url: bedURL, format: "bed" }],
    });
    await expect
      .poll(() => countInSvg(live, "later"), { timeout: 30_000, interval: 250 })
      .toBeGreaterThan(0);
    await wait(500);
    const doc = exported(live);
    const muted = cssColor(defaultTheme.muted);
    const texts = Array.from(doc.querySelectorAll("text"));
    const fill = (n: Element) => cssColor(n.getAttribute("fill") ?? "black");
    // Track names: muted text with no box around it. Before the fix they
    // were dark grey in a dark outline.
    for (const name of ["beds", "later"]) {
      const text = texts.find((t) => t.textContent === name) as Element;
      expect(fill(text)).toBe(muted);
      expect(text.getAttribute("font-family")).toContain(
        (defaultTheme.fontFamily.split(",")[0] as string).trim(),
      );
    }
    expect(doc.querySelector('rect[stroke="rgb(68, 68, 68)"]')).toBeNull();
    // Ruler labels: muted, where igv.js draws them black.
    const ruler = texts.filter((t) => /\bbp\b/.test(t.textContent ?? ""));
    expect(ruler.length).toBeGreaterThan(0);
    for (const t of ruler) expect(fill(t)).toBe(muted);
    // No text is black or igv's dark grey.
    for (const t of texts) {
      expect([cssColor("black"), cssColor("rgb(68,68,68)")]).not.toContain(
        fill(t),
      );
    }
    // Features with no colour of their own: the first theme colour, where
    // igv.js uses its navy.
    const svg = live.exportSVG?.() ?? "";
    expect(svg).not.toMatch(/rgb\(0,\s*0,\s*150\)/);
    const theme = cssColor(defaultTheme.categorical[0] as string);
    const marks = Array.from(doc.querySelectorAll("rect, path")).filter(
      (n) =>
        cssColor(n.getAttribute("fill") ?? "none") === theme ||
        cssColor(n.getAttribute("stroke") ?? "none") === theme,
    );
    expect(marks.length).toBeGreaterThan(0);
  });

  it("shows no ideogram for a reference with no cytobands", async () => {
    const el = mountPoint();
    instance = createIgv(el, { options: { config } });
    const live = instance;
    await expect
      .poll(() => live.exportSVG?.() ?? null, {
        timeout: 30_000,
        interval: 250,
      })
      .toContain("<svg");
    // Before the fix igv.js drew an empty rounded outline there.
    expect(find(el, ".igv-ideogram-canvas")).toEqual([]);
  });

  it("draws an ideogram with cytobands in greys", async () => {
    const el = mountPoint();
    instance = createIgv(el, {
      options: {
        config: {
          ...config,
          reference: { ...config.reference, cytobandURL },
          locus: "chrT:200-700",
        },
      },
    });
    const live = instance;
    await expect
      .poll(() => find(el, ".igv-ideogram-canvas").length, {
        timeout: 30_000,
        interval: 250,
      })
      .toBe(1);
    await expect
      .poll(() => live.exportSVG?.() ?? null, {
        timeout: 30_000,
        interval: 250,
      })
      .toContain("<svg");
    await wait(500);
    const canvas = find(el, ".igv-ideogram-canvas")[0] as HTMLCanvasElement;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let inked = 0;
    let red = 0;
    let black = 0;
    for (let i = 0; i < px.length; i += 4) {
      const [r, g, b, a] = [px[i], px[i + 1], px[i + 2], px[i + 3]] as number[];
      if (a < 200) continue;
      if (r < 250) inked += 1;
      // igv.js draws the centromere dark red and the region in view red.
      if (r - Math.max(g, b) > 40) red += 1;
      if (r + g + b < 60) black += 1;
    }
    expect(inked).toBeGreaterThan(100);
    expect(red).toBe(0);
    expect(black).toBe(0);
    // The export has no red either.
    const svg = live.exportSVG?.() ?? "";
    expect(svg).not.toMatch(/rgb\(150,\s*(0|10),\s*(0|10)\)|"red"/);
  });
});
