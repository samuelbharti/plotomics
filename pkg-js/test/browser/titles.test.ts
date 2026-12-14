import { afterEach, describe, expect, it } from "vitest";
import { createIgv } from "../../src/components/igv.js";
import { createKm } from "../../src/components/km.js";
import { createProfile } from "../../src/components/profile.js";
import {
  DEFAULT_PADDING,
  type PlotomicsInstance,
  type TitleOptions,
  defaultTheme,
  layoutTitles,
} from "../../src/core/index.js";
import { PLOTS, type Plot, settled } from "./plots.js";

// The title, the subtitle and the caption every plot takes: drawn over the
// padding, with the plot in the height they leave, on screen and in both
// exports.

const W = 640;
const TEXTS = {
  title: "Overall survival",
  subtitle: "Three risk groups of a simulated cohort",
  caption: "Source: simulated data",
};
/** The plots drawn with WebGL, whose PNG can differ from frame to frame. */
const WEBGL = ["volcano", "embedding", "network"];

let instances: PlotomicsInstance<unknown>[] = [];
afterEach(() => {
  for (const i of instances) i.destroy();
  instances = [];
  document.body.replaceChildren();
});

function mount(plot: Plot) {
  const el = document.createElement("div");
  el.style.cssText = `width:${W}px;height:${plot.height}px;`;
  document.body.appendChild(el);
  const inst = plot.make(el);
  instances.push(inst);
  return { el, inst };
}

const titled = (inst: PlotomicsInstance<unknown>, o: TitleOptions) =>
  inst.setOptions(o as never);

function layer(el: HTMLElement): SVGSVGElement | null {
  return el.querySelector("svg[data-plotomics-titles]");
}

function lines(el: HTMLElement): [string | null, string | null][] {
  return Array.from(layer(el)?.querySelectorAll("text") ?? []).map((t) => [
    t.getAttribute("data-plotomics-title"),
    t.textContent,
  ]);
}

/** The SVG shapes and canvases of the plot itself, not of the titles. */
function plotNodes(el: HTMLElement): Element[] {
  const titles = layer(el);
  return [
    ...Array.from(el.querySelectorAll("svg *")).filter(
      (n) => n instanceof SVGGraphicsElement && !titles?.contains(n),
    ),
    ...Array.from(el.querySelectorAll("canvas")),
  ];
}

/**
 * How often `run` encodes a canvas as an image and decodes an image into a
 * bitmap.
 */
async function codecCalls(run: () => Promise<unknown>) {
  let encodes = 0;
  let decodes = 0;
  const toBlob = HTMLCanvasElement.prototype.toBlob;
  const bitmap = window.createImageBitmap;
  HTMLCanvasElement.prototype.toBlob = function (
    this: HTMLCanvasElement,
    ...args: Parameters<HTMLCanvasElement["toBlob"]>
  ) {
    encodes += 1;
    return toBlob.apply(this, args);
  };
  window.createImageBitmap = ((...args: Parameters<typeof bitmap>) => {
    decodes += 1;
    return bitmap.apply(window, args);
  }) as typeof bitmap;
  try {
    await run();
  } finally {
    HTMLCanvasElement.prototype.toBlob = toBlob;
    window.createImageBitmap = bitmap;
  }
  return { encodes, decodes };
}

/** Whether two buffers hold the same bytes. */
function sameBytes(a: ArrayBuffer, b: ArrayBuffer): boolean {
  if (a.byteLength !== b.byteLength) return false;
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  return x.every((v, i) => v === y[i]);
}

/** The pixels of a PNG, with its width and height. */
async function pixels(png: Blob) {
  const bitmap = await createImageBitmap(png);
  const c = document.createElement("canvas");
  c.width = bitmap.width;
  c.height = bitmap.height;
  const ctx = c.getContext("2d") as CanvasRenderingContext2D;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const data = ctx.getImageData(0, 0, c.width, c.height).data;
  return { data, w: c.width, h: c.height };
}

/**
 * The dark pixels of a PNG of an element `cssW` px wide in a band from
 * `top` to `bottom` CSS px, over its left half.
 */
async function inkIn(png: Blob, cssW: number, top: number, bottom: number) {
  const { data, w, h } = await pixels(png);
  const k = w / cssW;
  let n = 0;
  for (
    let y = Math.floor(top * k);
    y < Math.min(h, Math.ceil(bottom * k));
    y += 1
  ) {
    for (let x = 0; x < w / 2; x += 1) {
      const i = (y * w + x) * 4;
      if (
        (data[i] as number) < 170 &&
        (data[i + 1] as number) < 170 &&
        (data[i + 2] as number) < 170
      ) {
        n += 1;
      }
    }
  }
  return n;
}

describe.each(PLOTS)("$name with a title, a subtitle and a caption", (plot) => {
  const room = layoutTitles(TEXTS, W, plot.height, defaultTheme);
  const plotTop = DEFAULT_PADDING + room.top;
  const plotBottom = plot.height - DEFAULT_PADDING - room.bottom;

  it("draws them over the padding, and the plot in the height left", async () => {
    const { el, inst } = mount(plot);
    await settled(plot.name);
    titled(inst, TEXTS);
    await settled(plot.name);
    expect(lines(el)).toEqual([
      ["title", TEXTS.title],
      ["subtitle", TEXTS.subtitle],
      ["caption", TEXTS.caption],
    ]);
    const box = el.getBoundingClientRect();
    const texts = Array.from(layer(el)?.querySelectorAll("text") ?? []);
    for (const t of texts) {
      expect(Number(t.getAttribute("x"))).toBe(DEFAULT_PADDING);
      const r = t.getBoundingClientRect();
      expect(r.left).toBeGreaterThanOrEqual(box.left + DEFAULT_PADDING - 1);
      expect(r.right).toBeLessThanOrEqual(box.right - DEFAULT_PADDING + 0.5);
    }
    const [title, subtitle, caption] = texts.map((t) =>
      t.getBoundingClientRect(),
    );
    expect(title?.top).toBeGreaterThanOrEqual(box.top + DEFAULT_PADDING - 0.5);
    expect(subtitle?.top).toBeGreaterThanOrEqual((title?.bottom ?? 0) - 0.5);
    expect(subtitle?.bottom).toBeLessThanOrEqual(box.top + plotTop + 0.5);
    expect(caption?.top).toBeGreaterThanOrEqual(box.top + plotBottom - 0.5);
    expect(caption?.bottom).toBeLessThanOrEqual(
      box.bottom - DEFAULT_PADDING + 0.5,
    );
    // The title is semibold in the foreground colour, the others muted.
    expect(texts[0]?.getAttribute("font-weight")).toBe("600");
    expect(texts[0]?.getAttribute("fill")).toBe(defaultTheme.foreground);
    expect(texts[1]?.getAttribute("fill")).toBe(defaultTheme.muted);
    expect(texts[2]?.getAttribute("fill")).toBe(defaultTheme.muted);
    // Nothing of the plot runs into the title or the caption.
    const over: string[] = [];
    for (const node of plotNodes(el)) {
      const r = node.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (
        r.top < box.top + plotTop - 0.5 ||
        r.bottom > box.top + plotBottom + 0.5
      ) {
        over.push(`${node.localName} ${node.textContent ?? ""}`.trim());
      }
    }
    expect(over).toEqual([]);
  });

  it("keeps them in the SVG export and in the PNG export at any scale", async () => {
    const { el, inst } = mount(plot);
    await settled(plot.name);
    titled(inst, TEXTS);
    await settled(plot.name);
    const svg = inst.exportSVG?.();
    if (svg) {
      const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
      expect(
        Array.from(doc.querySelectorAll("[data-plotomics-title]")).map(
          (t) => t.textContent,
        ),
      ).toEqual([TEXTS.title, TEXTS.subtitle, TEXTS.caption]);
      // The colours are written out, so the file reads the same anywhere.
      for (const t of Array.from(
        doc.querySelectorAll("[data-plotomics-title]"),
      )) {
        expect(t.getAttribute("fill")).toMatch(/^#|^rgb/);
      }
    }
    for (const scale of [1, 2]) {
      const png = (await inst.exportPNG?.(scale)) as Blob;
      expect(png).toBeTruthy();
      // The title block and the caption are drawn where they are on screen.
      expect(await inkIn(png, W, DEFAULT_PADDING, plotTop - 4)).toBeGreaterThan(
        60 * scale * scale,
      );
      expect(
        await inkIn(png, W, plotBottom + 4, plot.height - DEFAULT_PADDING),
      ).toBeGreaterThan(20 * scale * scale);
    }
    expect(el.contains(layer(el))).toBe(true);
  });

  it("encodes a titled PNG once, as an untitled one", async () => {
    // The text is drawn in the plot's own pass over the image. Decoded
    // and encoded again, a titled PNG took twice as long, and on a busy
    // page each encode can wait up to a second for the browser.
    const { inst } = mount(plot);
    await settled(plot.name);
    const plain = await codecCalls(() => inst.exportPNG?.(1) as Promise<Blob>);
    expect(plain.encodes).toBeGreaterThan(0);
    titled(inst, TEXTS);
    await settled(plot.name);
    const png = { blob: null as Blob | null };
    const calls = await codecCalls(async () => {
      png.blob = (await inst.exportPNG?.(1)) as Blob;
    });
    expect(calls).toEqual(plain);
    expect(calls.decodes).toBe(0);
    const room = layoutTitles(TEXTS, W, plot.height, defaultTheme);
    expect(
      await inkIn(
        png.blob as Blob,
        W,
        DEFAULT_PADDING,
        DEFAULT_PADDING + room.top - 4,
      ),
    ).toBeGreaterThan(60);
  });

  it("follows setOptions() and resize(), and goes when they are cleared", async () => {
    const { el, inst } = mount(plot);
    await settled(plot.name);
    const before = WEBGL.includes(plot.name)
      ? null
      : await (await inst.exportPNG?.(1))?.arrayBuffer();
    const children = el.childElementCount;
    // The profile plot here draws the title its data carries.
    const own = lines(el);
    titled(inst, TEXTS);
    await settled(plot.name);
    titled(inst, { title: "Progression-free survival" });
    expect(lines(el).map(([, text]) => text)).toEqual([
      "Progression-free survival",
      TEXTS.subtitle,
      TEXTS.caption,
    ]);
    // A smaller element: the caption moves up with its bottom.
    el.style.height = `${plot.height - 60}px`;
    inst.resize(W, plot.height - 60);
    await settled(plot.name);
    const caption = layer(el)?.querySelector(
      '[data-plotomics-title="caption"]',
    ) as SVGTextElement;
    const box = el.getBoundingClientRect();
    expect(caption.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      box.bottom - DEFAULT_PADDING + 0.5,
    );
    expect(layer(el)?.getAttribute("height")).toBe(String(plot.height - 60));
    el.style.height = `${plot.height}px`;
    inst.resize(W, plot.height);
    titled(inst, { title: "", subtitle: "", caption: "" });
    await settled(plot.name);
    expect(lines(el)).toEqual(own);
    expect(el.childElementCount).toBe(children);
    if (before) {
      // The plot has its padding back, as before the titles. On a busy CI
      // machine one PNG export alone can take over 5 s, so the poll waits
      // longer than that; a plot that does not come back still fails.
      await expect
        .poll(
          async () => {
            const now = await (await inst.exportPNG?.(1))?.arrayBuffer();
            return now ? sameBytes(now, before) : false;
          },
          { timeout: 30_000, interval: 100 },
        )
        .toBe(true);
    }
  });

  it("adds nothing to a plot with no titles", async () => {
    const { el, inst } = mount(plot);
    await settled(plot.name);
    const children = Array.from(el.children).map((c) => c.localName);
    const own = lines(el);
    titled(inst, { title: "", subtitle: " ", caption: "" });
    await settled(plot.name);
    expect(lines(el)).toEqual(own);
    expect(Array.from(el.children).map((c) => c.localName)).toEqual(children);
    // Only the profile plot here has a title, from its data.
    expect(own.length).toBe(plot.name === "profile" ? 1 : 0);
  });
});

describe("titles of the profile plot", () => {
  const data = (title?: string) => ({
    columns: { value: [10, 2, 7, 4], group: ["A", "A", "B", "B"] },
    meta: title ? { title } : {},
  });
  function make(title: string | undefined, options: TitleOptions = {}) {
    const el = document.createElement("div");
    el.style.cssText = "width:600px;height:380px;";
    document.body.appendChild(el);
    const inst = createProfile(el, { data: data(title), options });
    instances.push(inst as PlotomicsInstance<unknown>);
    return { el, inst };
  }
  const titleTexts = (el: HTMLElement, text: string) =>
    Array.from(el.querySelectorAll("text")).filter(
      (t) => t.textContent === text,
    );

  it("draws meta.title once, as the title option", () => {
    const { el } = make("Expression by group");
    expect(lines(el)).toEqual([["title", "Expression by group"]]);
    expect(titleTexts(el, "Expression by group")).toHaveLength(1);
  });

  it("lets the title option win over meta.title", () => {
    const { el, inst } = make("From the data", { title: "From the option" });
    expect(lines(el)).toEqual([["title", "From the option"]]);
    inst.setOptions({ title: "" });
    expect(lines(el)).toEqual([["title", "From the data"]]);
    inst.setData(data());
    expect(layer(el)).toBeNull();
  });
});

describe("titles given when the plot is made", () => {
  it("draws them on a km plot made with them", () => {
    const el = document.createElement("div");
    el.style.cssText = "width:640px;height:520px;";
    document.body.appendChild(el);
    const inst = createKm(el, {
      data: {
        columns: {
          time: [0, 5, 0, 5],
          surv: [1, 0.8, 1, 0.6],
          group: ["a", "a", "b", "b"],
        },
      },
      options: { ...TEXTS },
    });
    instances.push(inst as PlotomicsInstance<unknown>);
    expect(lines(el).map(([role]) => role)).toEqual([
      "title",
      "subtitle",
      "caption",
    ]);
    // The plot starts under the title block.
    const room = layoutTitles(TEXTS, 640, 520, defaultTheme);
    const top = el.getBoundingClientRect().top + DEFAULT_PADDING + room.top;
    for (const node of plotNodes(el)) {
      const r = node.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      expect(r.top).toBeGreaterThanOrEqual(top - 0.5);
    }
  });

  it("draws them on an IGV browser and in its exports", async () => {
    const el = document.createElement("div");
    el.style.cssText = "width:800px;height:300px;";
    document.body.appendChild(el);
    const fastaURL = new URL("./fixtures/tiny.fa", import.meta.url).href;
    const inst = createIgv(el, {
      options: {
        config: {
          reference: { id: "tiny", name: "tiny", fastaURL, indexed: false },
          loadDefaultGenomes: false,
          locus: "chrT:1-1200",
        },
        ...TEXTS,
      },
    });
    instances.push(inst as PlotomicsInstance<unknown>);
    expect(lines(el).map(([role]) => role)).toEqual([
      "title",
      "subtitle",
      "caption",
    ]);
    await expect
      .poll(() => inst.exportSVG?.() ?? null, {
        timeout: 30_000,
        interval: 250,
      })
      .toContain("<svg");
    const svg = inst.exportSVG?.() ?? "";
    expect(svg).toContain(TEXTS.title);
    expect(svg).toContain(TEXTS.caption);
    // The browser starts under the title block.
    const room = layoutTitles(TEXTS, 800, 300, defaultTheme);
    const host = Array.from(el.children).find(
      (c) => c.localName === "div",
    ) as HTMLElement;
    // igv.js draws in a shadow root of the host.
    const view = host.shadowRoot?.querySelector("div") as HTMLElement;
    expect(
      view.getBoundingClientRect().top - el.getBoundingClientRect().top,
    ).toBeCloseTo(DEFAULT_PADDING + room.top, 0);
    const png = (await inst.exportPNG?.(1)) as Blob;
    expect(
      await inkIn(png, 800, DEFAULT_PADDING, DEFAULT_PADDING + room.top - 4),
    ).toBeGreaterThan(60);
  });
});
