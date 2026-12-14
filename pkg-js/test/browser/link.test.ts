import { afterEach, describe, expect, it } from "vitest";
import { createEmbedding } from "../../src/components/embedding.js";
import { createHeatmap } from "../../src/components/heatmap.js";
import { createSpatial } from "../../src/components/spatial.js";
import { createVolcano } from "../../src/components/volcano.js";
import {
  type LinkMessage,
  type PlotomicsFactory,
  type PlotomicsInstance,
  createLinkPort,
  linkPlots,
} from "../../src/core/index.js";
import { makeAnywidget } from "../../src/lib/anywidget.js";

// Linked plots on one page: a lasso, hover or zoom in one plot shows in the
// others of its link group.

const poll = { timeout: 10_000, interval: 50 };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let instances: PlotomicsInstance<unknown>[] = [];
afterEach(() => {
  for (const i of instances) i.destroy();
  instances = [];
  document.body.replaceChildren();
});

/** A sized element at a fixed place in the page, so plots sit side by side. */
function box(left: number, top: number, width = 560, height = 360) {
  const el = document.createElement("div");
  el.style.cssText = `position:absolute;left:${left}px;top:${top}px;width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

/** Mouse event options at a fraction of a rectangle, with the button down. */
function at(r: DOMRect, fx: number, fy: number, buttons = 1) {
  return {
    clientX: r.left + fx * r.width,
    clientY: r.top + fy * r.height,
    bubbles: true,
    buttons,
  };
}

/**
 * Drag a lasso through `corners`, fractions of `target`'s rectangle: the
 * press on `target`, the moves and the release on the window.
 */
async function lasso(target: Element, corners: [number, number][]) {
  const r = target.getBoundingClientRect();
  const [fx0, fy0] = corners[0] as [number, number];
  target.dispatchEvent(new MouseEvent("mousedown", at(r, fx0, fy0)));
  for (const [fx, fy] of [
    ...corners.slice(1),
    corners[0] as [number, number],
  ]) {
    for (let s = 1; s <= 8; s += 1) {
      window.dispatchEvent(new MouseEvent("mousemove", at(r, fx, fy)));
      await wait(5);
    }
  }
  window.dispatchEvent(new MouseEvent("mouseup", at(r, fx0, fy0, 0)));
}

/** Pixels of a canvas that are strongly red, left and right of its middle. */
function redPixels(canvas: HTMLCanvasElement): [number, number] {
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const { width, height } = canvas;
  const d = ctx.getImageData(0, 0, width, height).data;
  let left = 0;
  let right = 0;
  for (let i = 0; i < d.length; i += 4) {
    const red =
      (d[i] as number) > 170 &&
      (d[i + 1] as number) < 130 &&
      (d[i + 2] as number) < 130;
    if (!red) continue;
    if ((i / 4) % width < width / 2) left += 1;
    else right += 1;
  }
  return [left, right];
}

/** Twenty cells: ten on the left of the embedding and the tissue, ten on the right. */
const barcodes = Array.from({ length: 20 }, (_, i) => `cell-${i}`);
const left = (i: number) => i < 10;
const cells = {
  columns: {
    x: barcodes.map((_, i) => (left(i) ? 0 : 5) + (i % 5) * 0.2),
    y: barcodes.map((_, i) => Math.floor((i % 10) / 5) * 0.5),
    label: barcodes,
  },
};
// The same cells on the slide, in another row order.
const order = barcodes.map((_, i) => 19 - i);
const spots = {
  columns: {
    x: order.map((i) => (left(i) ? 20 : 180) + (i % 5) * 10),
    y: order.map((i) => 40 + Math.floor((i % 10) / 5) * 10),
    label: order.map((i) => barcodes[i] as string),
    color: order.map(() => "tissue"),
  },
  meta: { spotDiameter: 8 },
};
/** The spot row of cell `i`. */
const spotRow = (i: number) => order.indexOf(i);
const red = { categorical: ["#d62728"] };

describe("linked embedding and spatial map", () => {
  it("fades the spots a lasso in the embedding leaves out", async () => {
    const elEmb = box(0, 0);
    const elSp = box(600, 0);
    const emb = createEmbedding(elEmb, {
      data: cells,
      options: { mouseMode: "lasso" },
    });
    const sp = createSpatial(elSp, {
      data: spots,
      options: { theme: red, showLegend: false },
    });
    instances.push(emb, sp);
    linkPlots([emb, sp]);
    await wait(300);
    const spCanvas = elSp.querySelector("canvas") as HTMLCanvasElement;
    const before = redPixels(spCanvas);
    expect(before[0]).toBeGreaterThan(0);
    expect(before[1]).toBeGreaterThan(0);

    // A lasso round the left half of the embedding: the cells 0 to 9.
    const embCanvas = elEmb.querySelector("canvas") as HTMLCanvasElement;
    await lasso(embCanvas, [
      [0.01, 0.01],
      [0.4, 0.01],
      [0.4, 0.99],
      [0.01, 0.99],
    ]);
    const wanted = barcodes
      .map((_, i) => i)
      .filter(left)
      .map(spotRow)
      .sort((a, b) => a - b);
    await expect
      .poll(() => emb.selectedIndices, poll)
      .toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    await expect.poll(() => sp.selectedIndices, poll).toEqual(wanted);
    // The spots of the cells left out fade; the selected keep their red.
    const after = redPixels(spCanvas);
    expect(after[0]).toBeGreaterThan(0);
    expect(after[1]).toBe(0);
  });

  it("selects the embedding cells of the spots a lasso in the tissue holds", async () => {
    const elEmb = box(0, 0);
    const elSp = box(600, 0);
    const emb = createEmbedding(elEmb, { data: cells });
    const seen: number[][] = [];
    const sp = createSpatial(elSp, {
      data: spots,
      options: { theme: red, showLegend: false, onSelect: (r) => seen.push(r) },
    });
    instances.push(emb, sp);
    linkPlots([emb, sp]);
    await wait(300);
    // A drag round the right half of the tissue: the cells 10 to 19. The
    // spots at the edge sit close to it, so the drag goes past it.
    const spCanvas = elSp.querySelector("canvas") as HTMLCanvasElement;
    await lasso(spCanvas, [
      [0.55, -0.05],
      [1.05, -0.05],
      [1.05, 1.05],
      [0.55, 1.05],
    ]);
    await expect
      .poll(() => emb.selectedIndices, poll)
      .toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
    expect(seen[seen.length - 1]).toEqual(sp.selectedIndices);
    expect(sp.selectedIndices).toEqual(
      [10, 11, 12, 13, 14, 15, 16, 17, 18, 19]
        .map(spotRow)
        .sort((a, b) => a - b),
    );
    // A double-click on the tissue clears the selection in both.
    elSp.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await expect.poll(() => emb.selectedIndices, poll).toEqual([]);
    expect(sp.selectedIndices).toEqual([]);
  });

  it("keeps a linked selection by key when new data arrives", async () => {
    const elSp = box(600, 0);
    const sp = createSpatial(elSp, { data: spots, options: { theme: red } });
    instances.push(sp);
    const group = "keys-hold";
    sp.setOptions({ linkGroup: group });
    const other = createLinkPort({ receive() {} });
    other.join(group);
    other.send({ channel: "select", keys: ["cell-3"] });
    expect(sp.selectedIndices).toEqual([spotRow(3)]);
    // The same spots in row order: cell 3 is now row 3.
    sp.setData({
      columns: {
        x: barcodes.map((_, i) => i * 10),
        y: barcodes.map(() => 10),
        label: barcodes,
      },
    });
    expect(sp.selectedIndices).toEqual([3]);
    other.leave();
  });
});

/**
 * The value and the page position of each number label of an axis: x labels
 * are centred on their tick, y labels end at the axis, level with theirs.
 */
function ticks(el: HTMLElement, axis: "x" | "y") {
  const anchor = axis === "x" ? "middle" : "end";
  return Array.from(
    el.querySelectorAll(`svg text[text-anchor="${anchor}"]`),
  ).flatMap((t) => {
    const text = (t.textContent ?? "").replace("\u2212", "-");
    const v = Number(text);
    if (text === "" || !Number.isFinite(v)) return [];
    const r = t.getBoundingClientRect();
    return [
      { v, p: axis === "x" ? r.left + r.width / 2 : r.top + r.height / 2 },
    ];
  });
}

/** The page position of value `v` on an axis, from its first and last label. */
function place(el: HTMLElement, axis: "x" | "y", v: number) {
  const t = ticks(el, axis);
  const a = t[0] as { v: number; p: number };
  const b = t[t.length - 1] as { v: number; p: number };
  return a.p + ((v - a.v) * (b.p - a.p)) / (b.v - a.v);
}

const genes = ["G1", "G2", "G3", "G4", "G5", "G6"];
const results = {
  columns: {
    x: [-3, -1.5, 0.5, 2, 3, 0],
    y: [2, 6, 9, 4, 1, 3],
    label: genes,
  },
};
// The heatmap lists the genes in another order.
const rows = ["G4", "G3", "G6", "G1", "G5", "G2"];
const matrix = {
  columns: { values: Array.from({ length: 6 * 4 }, (_, i) => (i * 7) % 11) },
  meta: {
    nrows: 6,
    ncols: 4,
    rowLabels: rows,
    colLabels: ["s1", "s2", "s3", "s4"],
  },
};

describe("linked volcano and heatmap", () => {
  it("outlines the heatmap row of the gene hovered in the volcano", async () => {
    const elVol = box(0, 0);
    const elHm = box(600, 0);
    const vol = createVolcano(elVol, {
      data: results,
      options: { labelTopN: 0, pointSize: 8 },
    });
    const hm = createHeatmap(elHm, { data: matrix });
    instances.push(vol, hm);
    linkPlots([vol, hm]);
    const layer = () =>
      elHm.querySelector("svg[data-plotomics-link]") as SVGSVGElement;
    await expect.poll(() => ticks(elVol, "x").length, poll).toBeGreaterThan(1);
    await wait(200);
    const canvas = elVol.querySelector("canvas") as HTMLCanvasElement;
    // G3, at fold change 0.5 and -log10 p 9.
    const p = {
      clientX: place(elVol, "x", 0.5),
      clientY: place(elVol, "y", 9),
    };
    canvas.dispatchEvent(new MouseEvent("mouseenter", p));
    canvas.dispatchEvent(new MouseEvent("mousemove", { ...p, bubbles: true }));
    await expect
      .poll(() => layer().querySelector("text")?.textContent ?? "", poll)
      .toBe("G3");
    // The outline spans the row of G3, the second row.
    const outline = layer().querySelectorAll("rect")[1] as SVGRectElement;
    const label = Array.from(elHm.querySelectorAll("svg text")).find(
      (t) => t.textContent === "G3" && !layer().contains(t),
    ) as SVGTextElement;
    const ly = label.getBoundingClientRect();
    const oy = outline.getBoundingClientRect();
    expect(oy.top).toBeLessThan(ly.top + ly.height / 2);
    expect(oy.bottom).toBeGreaterThan(ly.top + ly.height / 2);
    // Leaving the volcano clears the outline.
    elVol.dispatchEvent(new MouseEvent("mouseleave"));
    await expect.poll(() => layer().childElementCount, poll).toBe(0);
  });

  it("selects the gene of a clicked heatmap row label in the volcano", async () => {
    const elVol = box(0, 0);
    const elHm = box(600, 0);
    const vol = createVolcano(elVol, {
      data: results,
      options: { labelTopN: 0 },
    });
    const picked: number[][] = [];
    const hm = createHeatmap(elHm, {
      data: matrix,
      options: { onSelect: (r) => picked.push(r) },
    });
    instances.push(vol, hm);
    linkPlots([vol, hm]);
    await wait(300);
    const label = Array.from(elHm.querySelectorAll("svg text")).find(
      (t) => t.textContent === "G2",
    ) as SVGTextElement;
    const r = label.getBoundingClientRect();
    const click = (extra: MouseEventInit = {}) =>
      elHm.dispatchEvent(
        new MouseEvent("click", {
          clientX: r.left + r.width / 2,
          clientY: r.top + r.height / 2,
          bubbles: true,
          ...extra,
        }),
      );
    click();
    expect(hm.selectedIndices).toEqual([rows.indexOf("G2")]);
    expect(picked).toEqual([[rows.indexOf("G2")]]);
    await expect
      .poll(() => vol.selectedIndices, poll)
      .toEqual([genes.indexOf("G2")]);
    // The other rows fade under a veil.
    expect(elHm.querySelectorAll("svg [data-plotomics-veil]")).toHaveLength(1);
    // A second click on the one selected label clears it, there too.
    click();
    expect(hm.selectedIndices).toEqual([]);
    await expect.poll(() => vol.selectedIndices, poll).toEqual([]);
  });

  it("selects the heatmap rows of a volcano lasso", async () => {
    const elVol = box(0, 0);
    const elHm = box(600, 0);
    const vol = createVolcano(elVol, {
      data: results,
      options: { labelTopN: 0 },
    });
    const hm = createHeatmap(elHm, { data: matrix });
    instances.push(vol, hm);
    linkPlots([vol, hm], { channels: ["select"] });
    await wait(300);
    // A lasso with Shift held round the genes left of 0: G1 and G2.
    const canvas = elVol.querySelector("canvas") as HTMLCanvasElement;
    const r = canvas.getBoundingClientRect();
    const shift = (fx: number, fy: number, buttons = 1) => ({
      ...at(r, fx, fy, buttons),
      shiftKey: true,
    });
    canvas.dispatchEvent(new MouseEvent("mousedown", shift(0.01, 0.01)));
    for (const [fx, fy] of [
      [0.45, 0.01],
      [0.45, 0.99],
      [0.01, 0.99],
      [0.01, 0.02],
    ] as const) {
      for (let s = 1; s <= 8; s += 1) {
        window.dispatchEvent(new MouseEvent("mousemove", shift(fx, fy)));
        await wait(5);
      }
    }
    window.dispatchEvent(new MouseEvent("mouseup", shift(0.01, 0.02, 0)));
    await expect.poll(() => vol.selectedIndices, poll).toEqual([0, 1]);
    await expect
      .poll(() => hm.selectedIndices, poll)
      .toEqual([rows.indexOf("G1"), rows.indexOf("G2")].sort((a, b) => a - b));
  });
});

describe("linked views", () => {
  it("moves a second embedding with a zoom in the first, and sends nothing back", async () => {
    const elA = box(0, 0);
    const elB = box(600, 0);
    const sentA: LinkMessage[] = [];
    const sentB: LinkMessage[] = [];
    const data = {
      columns: {
        x: Array.from({ length: 200 }, (_, i) => (i % 20) * 0.5),
        y: Array.from({ length: 200 }, (_, i) => Math.floor(i / 20) * 0.5),
      },
    };
    const a = createEmbedding(elA, {
      data,
      options: { showAxes: true, onLink: (m) => sentA.push(m) },
    });
    const b = createEmbedding(elB, {
      data,
      options: { showAxes: true, onLink: (m) => sentB.push(m) },
    });
    instances.push(a, b);
    linkPlots([a, b], { channels: ["select", "hover", "view"] });
    const xLabels = (el: HTMLElement) => ticks(el, "x").map((t) => t.v);
    await expect.poll(() => xLabels(elA).length, poll).toBeGreaterThan(1);
    await wait(300);
    const start = xLabels(elA);
    expect(xLabels(elB)).toEqual(start);

    const canvas = elA.querySelector("canvas") as HTMLCanvasElement;
    const r = canvas.getBoundingClientRect();
    canvas.dispatchEvent(
      new WheelEvent("wheel", {
        deltaY: -600,
        clientX: r.left + r.width * 0.3,
        clientY: r.top + r.height * 0.5,
        bubbles: true,
        cancelable: true,
      }),
    );
    await expect.poll(() => xLabels(elA), poll).not.toEqual(start);
    await expect.poll(() => xLabels(elB), poll).toEqual(xLabels(elA));
    await wait(600);
    expect(sentA.some((m) => m.channel === "view")).toBe(true);
    // The view b took from a does not go back.
    expect(sentB.filter((m) => m.channel === "view")).toEqual([]);
  });
});

describe("linked plots through the kernel", () => {
  it("passes link messages to and from the Python widget", async () => {
    const traits: Record<string, unknown> = {
      data: { columns: {}, meta: {} },
      buffer: null,
      schema: null,
      options: { linkGroup: "kernel-group" },
      selected: [],
      _height: 300,
      _link_out: null,
      _link_in: null,
      _link_pages: [],
    };
    const handlers: Record<string, () => void> = {};
    const model = {
      get: (k: string) => traits[k],
      set: (k: string, v: unknown) => {
        traits[k] = v;
      },
      save_changes() {},
      on: (event: string, cb: () => void) => {
        handlers[event] = cb;
      },
      off() {},
    };
    // A stand-in plot with a place in the link group its options name.
    const got: LinkMessage[] = [];
    let send: (
      m: Parameters<ReturnType<typeof createLinkPort>["send"]>[0],
    ) => void = () => {};
    const factory: PlotomicsFactory<{
      linkGroup: string;
      onLink: (m: LinkMessage) => void;
    }> = (_el, initial) => {
      const port = createLinkPort({
        receive: (m) => got.push(m),
        sent: (m) => initial.options?.onLink?.(m),
      });
      port.join(initial.options?.linkGroup ?? null);
      send = (m) => port.send(m);
      return {
        setData() {},
        setOptions() {},
        resize() {},
        destroy: () => port.leave(),
      };
    };
    const el = box(0, 0);
    const teardown = makeAnywidget(factory).render({ model, el });

    // The widget names the page it is shown in, and each message it sends
    // says the page it comes from.
    const pages = traits._link_pages as string[];
    expect(pages).toHaveLength(1);
    // A selection goes to the kernel at once; hovers wait and go as one.
    send({ channel: "select", keys: ["a"] });
    expect(traits._link_out).toMatchObject({
      channel: "select",
      keys: ["a"],
      group: "kernel-group",
      page: pages[0],
    });
    send({ channel: "hover", key: "a" });
    send({ channel: "hover", key: "b" });
    expect((traits._link_out as LinkMessage).channel).toBe("select");
    await expect
      .poll(() => (traits._link_out as { key?: string }).key, poll)
      .toBe("b");

    // A message from a widget in another frame reaches the plots of the
    // group here, once. A plot that joins takes the group's selection.
    const neighbour: LinkMessage[] = [];
    const other = createLinkPort({ receive: (m) => neighbour.push(m) });
    other.join("kernel-group");
    expect(neighbour.map((m) => m.channel === "select" && m.keys)).toEqual([
      ["a"],
    ]);
    traits._link_in = {
      channel: "select",
      keys: ["z"],
      group: "kernel-group",
      source: "far",
      stamp: Date.now() + 1000,
    };
    handlers["change:_link_in"]?.();
    handlers["change:_link_in"]?.();
    expect(got.map((m) => m.channel === "select" && m.keys)).toEqual([["z"]]);
    expect(neighbour.map((m) => m.channel === "select" && m.keys)).toEqual([
      ["a"],
      ["z"],
    ]);
    other.leave();
    teardown();
  });
});
