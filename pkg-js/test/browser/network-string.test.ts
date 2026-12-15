import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import airwayFile from "../../../docs/data/airway.json";
import scaleFile from "../../../docs/data/string-scale.json";
import stringFile from "../../../docs/data/string.json";
import {
  type Airway,
  type Plot,
  type StringNet,
  type StringScale,
  stringNetwork,
  stringScale,
} from "../../dev/real-data.js";
import {
  type NetworkOptions,
  createNetwork,
} from "../../src/components/network.js";
import {
  FADED_OPACITY,
  type LinkMessage,
  type PlotomicsInstance,
  createLinkPort,
} from "../../src/core/index.js";

// The network on real data: the STRING network of the airway genes that
// respond to dexamethasone, coloured by log2 fold change on a colour bar,
// with the hub genes named at every zoom, linked to another plot, and the
// network of the bulk STRING file: 3,031 genes with a partner.

const airway = airwayFile as unknown as Airway;
const string = stringFile as unknown as StringNet;
const scale = scaleFile as unknown as StringScale;

const poll = { timeout: 30_000, interval: 50 };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let instances: PlotomicsInstance<unknown>[] = [];
afterEach(() => {
  for (const i of instances) i.destroy();
  instances = [];
  document.body.replaceChildren();
});

function container(width = 800, height = 560) {
  const el = document.createElement("div");
  el.style.cssText = `width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

/** The STRING demo with `options` on top of its own. */
function stringPlot(options: Partial<NetworkOptions> = {}) {
  const p = stringNetwork(string, airway);
  return { data: p.data, options: { ...p.options, ...options } };
}

function draw(
  el: HTMLElement,
  plot: Plot<NetworkOptions>,
): PlotomicsInstance<unknown> {
  const net = createNetwork(el, plot) as PlotomicsInstance<unknown>;
  instances.push(net);
  return net;
}

interface TextBox {
  text: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Record the boxes of the text in the last frame of sigma's labels canvas. */
function recordLabelBoxes() {
  const proto = CanvasRenderingContext2D.prototype;
  const realText = proto.fillText;
  const realClear = proto.clearRect;
  let boxes: TextBox[] = [];
  let frames = 0;
  const labels = (c: CanvasRenderingContext2D) =>
    c.canvas.className === "sigma-labels";
  proto.clearRect = function (
    this: CanvasRenderingContext2D,
    ...args: Parameters<typeof realClear>
  ) {
    if (labels(this)) {
      boxes = [];
      frames += 1;
    }
    return realClear.apply(this, args);
  };
  proto.fillText = function (
    this: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    maxWidth?: number,
  ) {
    if (labels(this)) {
      const m = this.measureText(text);
      boxes.push({
        text,
        left: x - m.actualBoundingBoxLeft,
        right: x + m.actualBoundingBoxRight,
        top: y - m.actualBoundingBoxAscent,
        bottom: y + m.actualBoundingBoxDescent,
      });
    }
    return maxWidth === undefined
      ? realText.call(this, text, x, y)
      : realText.call(this, text, x, y, maxWidth);
  };
  return {
    boxes: () => boxes,
    frames: () => frames,
    restore() {
      proto.fillText = realText;
      proto.clearRect = realClear;
    },
  };
}

/** The pairs of boxes whose letters overlap. */
function overlaps(boxes: readonly TextBox[]): string[] {
  const hits: string[] = [];
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i] as TextBox;
      const b = boxes[j] as TextBox;
      const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ix > 0 && iy > 0) hits.push(`${a.text} on ${b.text}`);
    }
  }
  return hits;
}

const nodesCanvas = (el: HTMLElement) =>
  el.querySelector("canvas.sigma-nodes") as HTMLCanvasElement;
const gradientBar = (el: HTMLElement) =>
  el.querySelector('rect[fill^="url(#"]') as SVGRectElement | null;
const svgTexts = (el: HTMLElement) =>
  Array.from(el.querySelectorAll("svg text")).map((t) => t.textContent ?? "");
const tooltip = (el: HTMLElement) =>
  Array.from(el.children).find((c) => c.tagName === "DIV") as HTMLElement;

/**
 * Move the pointer over the graph on a fine grid until a node is hovered;
 * its tooltip and the point, or null.
 */
async function hoverANode(
  el: HTMLElement,
): Promise<{ tip: string; target: Element; x: number; y: number } | null> {
  const r = nodesCanvas(el).getBoundingClientRect();
  let under: Element | null = null;
  for (let j = 0; j < 40; j += 1) {
    for (let i = 0; i < 60; i += 1) {
      const x = r.left + ((i + 0.5) / 60) * r.width;
      const y = r.top + ((j + 0.5) / 40) * r.height;
      const target = document.elementFromPoint(x, y) ?? el;
      const at = { clientX: x, clientY: y };
      if (target !== under) {
        under?.dispatchEvent(new MouseEvent("mouseleave", at));
        target.dispatchEvent(new MouseEvent("mouseenter", at));
        under = target;
      }
      target.dispatchEvent(
        new MouseEvent("mousemove", { ...at, bubbles: true }),
      );
      const tip = tooltip(el);
      if (tip?.style.opacity === "1") {
        return { tip: tip.textContent ?? "", target, x, y };
      }
    }
  }
  return null;
}

/** Move the pointer off the graph. */
function leave(el: HTMLElement, target: Element) {
  const r = el.getBoundingClientRect();
  const at = { clientX: r.right + 50, clientY: r.bottom + 50, bubbles: true };
  target.dispatchEvent(new MouseEvent("mousemove", at));
  target.dispatchEvent(new MouseEvent("mouseleave", at));
}

/** Pixels of the widget on screen in the red and the blue end of rdbu. */
async function rampPixels(el: HTMLElement) {
  const shot = await page.screenshot({ element: el, save: false });
  const bytes = Uint8Array.from(atob(shot), (c) => c.charCodeAt(0));
  const bitmap = await createImageBitmap(
    new Blob([bytes], { type: "image/png" }),
  );
  const c = document.createElement("canvas");
  c.width = bitmap.width;
  c.height = bitmap.height;
  const ctx = c.getContext("2d") as CanvasRenderingContext2D;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  let red = 0;
  let blue = 0;
  for (let i = 0; i < d.length; i += 4) {
    const [r, g, b] = [d[i] as number, d[i + 1] as number, d[i + 2] as number];
    if (r > 150 && g < 110 && b < 110) red += 1;
    if (b > 140 && r < 110 && g < 160) blue += 1;
  }
  return { red, blue };
}

const minus = (t: string) => t.replace("\u2212", "-");

describe("network of STRING genes coloured by fold change", () => {
  it("draws a colour bar with the title and the range, and no group legend", async () => {
    const el = container();
    const p = stringPlot();
    draw(el, p);
    await wait(300);
    const bar = gradientBar(el) as SVGRectElement;
    expect(bar).not.toBeNull();
    const texts = svgTexts(el);
    expect(texts).toContain("log2 fold change");
    // vmax 4 on a diverging ramp mirrors to -4, with 0 in the middle.
    const ticks = Array.from(el.querySelectorAll("[data-ramp-tick]")).map((t) =>
      Number(minus(t.textContent ?? "")),
    );
    expect(Math.min(...ticks)).toBe(-4);
    expect(Math.max(...ticks)).toBe(4);
    expect(ticks).toContain(0);
    expect(el.querySelectorAll("[data-legend-key]").length).toBe(0);
    // No gene lacks a value, so the bar has no NA swatch.
    expect(texts).not.toContain("NA");
    // Genes up in the treated cells are red, genes down are blue.
    const { red, blue } = await rampPixels(el);
    expect(red).toBeGreaterThan(200);
    expect(blue).toBeGreaterThan(200);
  });

  it("adds an NA swatch for a gene with no value", async () => {
    const el = container();
    const p = stringPlot();
    const value = [...(p.data.columns.value as number[])];
    value[0] = Number.NaN;
    draw(el, {
      data: { columns: { ...p.data.columns, value } },
      options: p.options,
    });
    await wait(100);
    expect(svgTexts(el)).toContain("NA");
  });

  it("puts the colour bar right, above, below, or nowhere", async () => {
    const el = container();
    const net = draw(el, stringPlot());
    await wait(100);
    const graph = () => nodesCanvas(el).getBoundingClientRect();
    const bar = () =>
      (gradientBar(el) as SVGRectElement).getBoundingClientRect();
    expect(bar().left).toBeGreaterThanOrEqual(graph().right);
    // Upright at the right, flat above and below.
    expect(bar().height).toBeGreaterThan(bar().width);
    net.setOptions({ legendPosition: "top" } as Partial<NetworkOptions>);
    expect(bar().bottom).toBeLessThanOrEqual(graph().top);
    expect(bar().width).toBeGreaterThan(bar().height);
    net.setOptions({ legendPosition: "bottom" } as Partial<NetworkOptions>);
    expect(bar().top).toBeGreaterThanOrEqual(graph().bottom);
    net.setOptions({ legendPosition: "none" } as Partial<NetworkOptions>);
    expect(gradientBar(el)).toBeNull();
  });

  it("names the value in the tooltip of a node", async () => {
    const el = container();
    draw(el, stringPlot());
    await wait(300);
    const hit = await hoverANode(el);
    expect(hit).not.toBeNull();
    expect(hit?.tip).toMatch(/log2 fold change: [-\u2212]?\d/);
    expect(hit?.tip).toMatch(/degree: \d+/);
  });
});

describe("network hub labels on the STRING genes", () => {
  const hubs = () => stringPlot().options.selectLabels as string[];

  it("names every hub at once, with no label over another", async () => {
    expect(hubs().length).toBe(11);
    for (const [width, fontSize] of [
      [600, 12],
      [600, 14],
      [600, 16],
      [600, 20],
      [900, 12],
      [900, 16],
      [900, 20],
    ] as const) {
      const rec = recordLabelBoxes();
      try {
        const el = container(width, 560);
        // A threshold no node reaches: only the hubs are named.
        const net = draw(
          el,
          stringPlot({ labelThreshold: 100, theme: { fontSize } }),
        );
        await expect.poll(() => rec.boxes().length, poll).toBeGreaterThan(0);
        await wait(300);
        const at = `${width} px, fontSize ${fontSize}`;
        const shown = rec.boxes().map((b) => b.text);
        expect([...shown].sort(), at).toEqual([...hubs()].sort());
        expect(overlaps(rec.boxes()), at).toEqual([]);
        // Every label inside the canvas.
        const c = nodesCanvas(el).getBoundingClientRect();
        for (const b of rec.boxes()) {
          expect(b.left, `${b.text} ${at}`).toBeGreaterThanOrEqual(-0.5);
          expect(b.top, `${b.text} ${at}`).toBeGreaterThanOrEqual(-0.5);
          expect(b.right, `${b.text} ${at}`).toBeLessThanOrEqual(c.width + 0.5);
          expect(b.bottom, `${b.text} ${at}`).toBeLessThanOrEqual(
            c.height + 0.5,
          );
        }
        net.destroy();
        el.remove();
      } finally {
        rec.restore();
      }
    }
  });

  it("keeps the hubs among the labels of the grid, clear of them, as the view zooms", async () => {
    for (const fontSize of [12, 16]) {
      const rec = recordLabelBoxes();
      try {
        const el = container(800, 560);
        draw(el, stringPlot({ theme: { fontSize } }));
        await expect.poll(() => rec.boxes().length, poll).toBeGreaterThan(0);
        await wait(300);
        const mouse = el.querySelector(
          "canvas.sigma-mouse",
        ) as HTMLCanvasElement;
        const r = mouse.getBoundingClientRect();
        const at = {
          clientX: r.left + r.width * 0.5,
          clientY: r.top + r.height * 0.5,
        };
        for (const step of [0, 1, 2, 3]) {
          const visible = new Set(rec.boxes().map((b) => b.text));
          const tag = `fontSize ${fontSize}, zoom step ${step}`;
          expect(overlaps(rec.boxes()), tag).toEqual([]);
          if (step === 0) {
            // At the home view every hub is on the canvas and named, and
            // the grid names more genes besides.
            for (const h of hubs())
              expect(visible.has(h), `${h} ${tag}`).toBe(true);
            expect(visible.size, tag).toBeGreaterThan(hubs().length);
          }
          mouse.dispatchEvent(
            new WheelEvent("wheel", {
              ...at,
              deltaY: -300,
              bubbles: true,
              cancelable: true,
            }),
          );
          await wait(600);
        }
      } finally {
        rec.restore();
      }
    }
  });
});

describe("network of STRING genes in a link group", () => {
  it("fades all but the genes another plot selects, and circles the one it hovers", async () => {
    const el = container();
    const group = "string-genes";
    draw(el, stringPlot({ linkGroup: group }));
    await wait(300);
    const got: LinkMessage[] = [];
    const other = createLinkPort({ receive: (m) => got.push(m) });
    other.join(group);

    other.send({ channel: "select", keys: ["JUN", "PPARG", "no such gene"] });
    expect(nodesCanvas(el).style.opacity).toBe(String(FADED_OPACITY));
    other.send({ channel: "select", keys: [] });
    expect(nodesCanvas(el).style.opacity).toBe("");

    const layer = el.querySelector(
      'svg[data-plotomics-link="hover"]',
    ) as SVGSVGElement;
    other.send({ channel: "hover", key: "JUN" });
    // A halo and an outline.
    expect(layer.querySelectorAll("circle").length).toBe(2);
    const circle = layer.querySelector("circle") as SVGCircleElement;
    const c = nodesCanvas(el).getBoundingClientRect();
    const l = layer.getBoundingClientRect();
    const cx = l.left + Number(circle.getAttribute("cx"));
    const cy = l.top + Number(circle.getAttribute("cy"));
    expect(cx).toBeGreaterThanOrEqual(c.left);
    expect(cx).toBeLessThanOrEqual(c.right);
    expect(cy).toBeGreaterThanOrEqual(c.top);
    expect(cy).toBeLessThanOrEqual(c.bottom);
    other.send({ channel: "hover", key: null });
    expect(layer.querySelectorAll("circle").length).toBe(0);

    // A hover and a click here reach the other plot, by gene.
    const hit = await hoverANode(el);
    if (!hit) throw new Error("no node under the pointer");
    const gene = hit.tip.split("log2 fold change")[0] as string;
    const hovers = got.filter((m) => m.channel === "hover");
    expect(hovers.at(-1)).toMatchObject({ channel: "hover", key: gene });
    hit.target.dispatchEvent(
      new MouseEvent("click", {
        clientX: hit.x,
        clientY: hit.y,
        bubbles: true,
      }),
    );
    await expect
      .poll(() => got.filter((m) => m.channel === "select").at(-1), poll)
      .toMatchObject({ channel: "select", keys: [gene] });
    expect(nodesCanvas(el).style.opacity).toBe(String(FADED_OPACITY));
    leave(el, hit.target);
    other.leave();
  });

  it("keeps a node with no link key selected here, and clears only a selection the group holds", async () => {
    // As a point with no key in the volcano: the node stays selected in the
    // network, and the group hears no key from it.
    const el = container();
    const group = "string-no-keys";
    const plot = stringPlot({ linkGroup: group, linkKey: "key" });
    const n = (plot.data.columns.id as ArrayLike<unknown>).length;
    plot.data = {
      ...plot.data,
      columns: { ...plot.data.columns, key: new Array(n).fill(null) },
    };
    draw(el, plot);
    await wait(300);
    const got: LinkMessage[] = [];
    const other = createLinkPort({ receive: (m) => got.push(m) });
    other.join(group);
    const selects = () => got.filter((m) => m.channel === "select");
    const hit = await hoverANode(el);
    if (!hit) throw new Error("no node under the pointer");
    const click = () =>
      hit.target.dispatchEvent(
        new MouseEvent("click", {
          clientX: hit.x,
          clientY: hit.y,
          bubbles: true,
        }),
      );

    // With no selection in the group, the click selects the node here and
    // sends nothing, so the other plots keep what they show.
    click();
    await expect
      .poll(() => nodesCanvas(el).style.opacity, poll)
      .toBe(String(FADED_OPACITY));
    await wait(100);
    expect(selects()).toEqual([]);

    // With a selection from the group, the click replaces it: the node is
    // selected here and the group's selection is cleared.
    other.send({ channel: "select", keys: ["JUN"] });
    // Past sigma's double-click time, so the click counts as one.
    await wait(400);
    click();
    await expect.poll(() => selects().length, poll).toBe(1);
    expect(selects()[0]).toMatchObject({ channel: "select", keys: [] });
    expect(nodesCanvas(el).style.opacity).toBe(String(FADED_OPACITY));
    leave(el, hit.target);
    other.leave();
  });
});

/** The screen box of an element. */
function rect(e: Element) {
  const r = e.getBoundingClientRect();
  return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
}
type Rect = ReturnType<typeof rect>;
const cross = (a: Rect, b: Rect) =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;

/**
 * The marks of the legends, each with its box: the texts and the bar of
 * the colour bar, and the texts and circles of the size key.
 */
function legendMarks(el: HTMLElement): { name: string; box: Rect }[] {
  const key = el.querySelector("[data-size-key]");
  const svg = key?.closest("svg");
  if (!svg) return [];
  const marks: { name: string; box: Rect }[] = [];
  for (const t of svg.querySelectorAll("text")) {
    marks.push({ name: `text ${t.textContent}`, box: rect(t) });
  }
  for (const c of svg.querySelectorAll("[data-size-key] circle")) {
    marks.push({ name: `circle r=${c.getAttribute("r")}`, box: rect(c) });
  }
  const bar = gradientBar(el);
  if (bar) marks.push({ name: "colour bar", box: rect(bar) });
  return marks;
}

describe("network size key on the STRING genes", () => {
  it("keys the node sizes by the number of partners, under the colour bar", async () => {
    const el = container();
    const p = stringPlot();
    draw(el, p);
    await wait(300);
    const key = el.querySelector("[data-size-key]") as SVGGElement;
    expect(key).not.toBeNull();
    const sizeKey = p.options.sizeKey as NonNullable<NetworkOptions["sizeKey"]>;
    const texts = Array.from(key.querySelectorAll("text")).map(
      (t) => t.textContent,
    );
    expect(texts).toEqual([
      "STRING partners",
      ...sizeKey.values.map((v) => String(v)),
    ]);
    const radii = Array.from(key.querySelectorAll("circle")).map((c) =>
      Number(c.getAttribute("r")),
    );
    expect(radii).toEqual(sizeKey.radii);
    // The radii of the nodes run from 3 to 12 px, by area.
    const size = p.data.columns.size as ArrayLike<number>;
    expect(Math.min(...Array.from(size))).toBeCloseTo(3, 6);
    expect(Math.max(...Array.from(size))).toBeCloseTo(12, 6);
    // Under the colour bar, right of the graph.
    const bar = rect(gradientBar(el) as SVGRectElement);
    const graph = rect(nodesCanvas(el));
    expect(rect(key).top).toBeGreaterThan(bar.bottom);
    expect(rect(key).left).toBeGreaterThanOrEqual(graph.right);
    // Plain sizes in px draw no key.
    el.remove();
    const plain = container();
    const { sizeKey: _, ...rest } = p.options;
    draw(plain, { data: p.data, options: rest });
    await wait(100);
    expect(plain.querySelector("[data-size-key]")).toBeNull();
  });

  it("keeps the key clear of the colour bar and inside the plot at every size, font and legend place", async () => {
    const p = stringPlot();
    const values = (p.options.sizeKey?.values ?? []).length;
    const misses: string[] = [];
    let drawn = 0;
    for (const [w, h] of [
      [400, 300],
      [480, 360],
      [800, 560],
      [1000, 700],
    ] as const) {
      for (const fontSize of [12, 14, 16, 20]) {
        for (const legendPosition of ["right", "top", "bottom"] as const) {
          const el = container(w, h);
          const net = draw(el, {
            data: p.data,
            options: { ...p.options, legendPosition, theme: { fontSize } },
          });
          await wait(60);
          const tag = `${w}x${h} font ${fontSize} ${legendPosition}`;
          const marks = legendMarks(el);
          const key = el.querySelector("[data-size-key]");
          if (key) drawn += 1;
          // At the right the colour bar leaves room for every row of the
          // key, as in the gallery card of 400 by 300 px.
          const rows = key ? key.querySelectorAll("circle").length : 0;
          if (key && legendPosition === "right" && rows < values) {
            misses.push(`${tag}: ${rows} of ${values} rows of the key`);
          }
          const box = rect(el);
          const graph = rect(nodesCanvas(el));
          for (let i = 0; i < marks.length; i += 1) {
            const a = marks[i] as { name: string; box: Rect };
            if (
              a.box.left < box.left - 0.5 ||
              a.box.right > box.right + 0.5 ||
              a.box.top < box.top - 0.5 ||
              a.box.bottom > box.bottom + 0.5
            ) {
              misses.push(`${tag}: ${a.name} outside the plot`);
            }
            if (cross(a.box, graph)) {
              misses.push(`${tag}: ${a.name} over the graph`);
            }
            for (let j = i + 1; j < marks.length; j += 1) {
              const b = marks[j] as { name: string; box: Rect };
              if (cross(a.box, b.box)) {
                misses.push(`${tag}: ${a.name} on ${b.name}`);
              }
            }
          }
          net.destroy();
          instances = instances.filter((i) => i !== net);
          el.remove();
        }
      }
    }
    expect(misses).toEqual([]);
    // The key has room in all but a few of the 48 plots.
    expect(drawn).toBeGreaterThanOrEqual(44);
  });
});

describe("network of 3,031 STRING genes", () => {
  it("draws the bulk STRING network, names its hubs and answers a hover", {
    timeout: 120_000,
  }, async () => {
    const plot = stringScale(scale);
    const nodes = (plot.data.columns.id as string[]).length;
    const edges = (plot.data.columns.source as string[]).length;
    expect(nodes).toBe(3031);
    expect(edges).toBe(14182);
    for (const fontSize of [12, 16]) {
      const rec = recordLabelBoxes();
      try {
        const el = container(1000, 700);
        const t0 = performance.now();
        draw(el, {
          data: plot.data,
          options: { ...plot.options, theme: { fontSize } },
        });
        const made = performance.now() - t0;
        await expect.poll(() => rec.boxes().length, poll).toBeGreaterThan(0);
        const first = performance.now() - t0;
        await wait(300);
        const shown = new Set(rec.boxes().map((b) => b.text));
        const tag = `fontSize ${fontSize}`;
        for (const h of plot.options.selectLabels as string[]) {
          expect(shown.has(h), `${h} ${tag}`).toBe(true);
        }
        expect(overlaps(rec.boxes()), tag).toEqual([]);
        const h0 = performance.now();
        const hit = await hoverANode(el);
        const hover = performance.now() - h0;
        expect(hit, tag).not.toBeNull();
        expect(hit?.tip).toMatch(/log2 fold change/);
        expect(el.querySelector("[data-size-key]"), tag).not.toBeNull();
        console.log(
          `STRING scale, ${nodes} nodes, ${edges} edges, ${tag}: ` +
            `made in ${made.toFixed(0)} ms, first labels at ` +
            `${first.toFixed(0)} ms, hover found in ${hover.toFixed(0)} ms, ` +
            `${shown.size} labels`,
        );
        if (hit) leave(el, hit.target);
      } finally {
        rec.restore();
      }
    }
  });
});
