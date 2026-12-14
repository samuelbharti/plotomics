import { afterEach, describe, expect, it } from "vitest";
import { createEmbedding } from "../../src/components/embedding.js";
import { createHeatmap } from "../../src/components/heatmap.js";
import { createVolcano } from "../../src/components/volcano.js";
import {
  type LinkMessage,
  type PlotomicsInstance,
  createLinkPort,
  linkPlots,
} from "../../src/core/index.js";

// Linked plots at omics scale: an embedding of 500k cells in 40 clusters, a
// volcano of 200k genes and a 1000 x 1000 heatmap in one link group. A
// lasso round 100k cells reaches the other two plots, and a hover from the
// group outlines its mark in all three.

const N_CELLS = 500_000;
const N_GENES = 200_000;
const N_ROWS = 1000;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const poll = { timeout: 30_000, interval: 20 };

let instances: PlotomicsInstance<unknown>[] = [];
afterEach(() => {
  for (const i of instances) i.destroy();
  instances = [];
  document.body.replaceChildren();
});

function box(left: number, top: number) {
  const el = document.createElement("div");
  el.style.cssText = `position:absolute;left:${left}px;top:${top}px;width:620px;height:460px;`;
  document.body.appendChild(el);
  return el;
}

/** A seeded uniform generator, and normal values from it. */
function normals(seed: number) {
  let s = seed >>> 0;
  const uniform = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  return () =>
    Math.sqrt(-2 * Math.log(Math.max(uniform(), 1e-12))) *
    Math.cos(2 * Math.PI * uniform());
}

/**
 * Cells in 40 clusters on a grid of 8 columns and 5 rows, the first row of
 * clusters at the top. Cell `i` is in cluster `i % 40`, so the cells of the
 * top row are spread over every part of the data.
 */
function cells() {
  const g = normals(7);
  const x = new Float32Array(N_CELLS);
  const y = new Float32Array(N_CELLS);
  const color: string[] = new Array(N_CELLS);
  const label: string[] = new Array(N_CELLS);
  for (let i = 0; i < N_CELLS; i += 1) {
    const c = i % 40;
    x[i] = (c % 8) * 10 + g();
    y[i] = (4 - Math.floor(c / 8)) * 10 + g();
    color[i] = `cluster ${c + 1}`;
    label[i] = `G${i}`;
  }
  return { columns: { x, y, color, label } };
}

function genes() {
  const g = normals(11);
  const x = new Float32Array(N_GENES);
  const y = new Float32Array(N_GENES);
  const label: string[] = new Array(N_GENES);
  for (let i = 0; i < N_GENES; i += 1) {
    x[i] = g() * 2;
    y[i] = Math.abs(g()) * 4;
    label[i] = `G${i}`;
  }
  return { columns: { x, y, label } };
}

function matrix() {
  const g = normals(13);
  const values = new Float32Array(N_ROWS * N_ROWS);
  for (let i = 0; i < values.length; i += 1) values[i] = g();
  const rowLabels = Array.from({ length: N_ROWS }, (_, i) => `G${i}`);
  return {
    columns: { values },
    meta: { nrows: N_ROWS, ncols: N_ROWS, rowLabels },
  };
}

/** The marks a plot's link layer outlines: each is a halo and a line. */
const outlines = (el: HTMLElement, shape: "circle" | "rect") =>
  el.querySelectorAll(`svg[data-plotomics-link] ${shape}`).length / 2;

describe("linked plots at scale", () => {
  it("passes a lasso of 100k cells and a hover to a volcano and a heatmap", async () => {
    const elEmb = box(0, 0);
    const elVol = box(640, 0);
    const elHm = box(0, 480);
    const sent: LinkMessage[] = [];
    const emb = createEmbedding(elEmb, {
      data: cells(),
      options: { mouseMode: "lasso", onLink: (m) => sent.push(m) },
    });
    const vol = createVolcano(elVol, {
      data: genes(),
      options: { labelTopN: 10 },
    });
    const hm = createHeatmap(elHm, { data: matrix() });
    instances.push(emb, vol, hm);
    const { group } = linkPlots([emb, vol, hm]);
    await wait(1500);

    // A hover from the group outlines gene 5 in each plot: a point in the
    // embedding and the volcano, a row in the heatmap.
    const port = createLinkPort({ receive() {} });
    port.join(group);
    port.send({ channel: "hover", key: "G5" });
    await expect.poll(() => outlines(elEmb, "circle"), poll).toBe(1);
    expect(outlines(elVol, "circle")).toBe(1);
    expect(outlines(elHm, "rect")).toBeGreaterThan(0);
    port.send({ channel: "hover", key: null });
    expect(outlines(elEmb, "circle")).toBe(0);
    port.leave();

    // A lasso round the top row of clusters: 8 of 40, so 100k cells.
    const canvas = elEmb.querySelector("canvas") as HTMLCanvasElement;
    const r = canvas.getBoundingClientRect();
    const at = (fx: number, fy: number, buttons = 1) => ({
      clientX: r.left + fx * r.width,
      clientY: r.top + fy * r.height,
      bubbles: true,
      buttons,
    });
    canvas.dispatchEvent(new MouseEvent("mousedown", at(0.005, 0.005)));
    for (const [fx, fy] of [
      [0.995, 0.005],
      [0.995, 0.19],
      [0.005, 0.19],
      [0.005, 0.006],
    ] as const) {
      for (let s = 1; s <= 8; s += 1) {
        window.dispatchEvent(new MouseEvent("mousemove", at(fx, fy)));
        await wait(5);
      }
    }
    window.dispatchEvent(new MouseEvent("mouseup", at(0.005, 0.006, 0)));
    await expect
      .poll(() => emb.selectedIndices.length, poll)
      .toBeGreaterThan(99_900);
    // The embedding gives its rows in the order the lasso found them.
    const rows = [...emb.selectedIndices].sort((a, b) => a - b);
    expect(rows.length).toBeLessThanOrEqual(100_000);
    expect(rows.every((i) => i % 40 < 8)).toBe(true);

    // The volcano and the heatmap take the genes of the same keys, in row
    // order. Compared in a loop, so a failure does not print 40k numbers.
    const same = (a: number[], b: number[]) =>
      a.length === b.length && a.every((v, i) => v === b[i]);
    expect(
      same(
        vol.selectedIndices,
        rows.filter((i) => i < N_GENES),
      ),
    ).toBe(true);
    expect(hm.selectedIndices).toEqual(rows.filter((i) => i < N_ROWS));
    // The heatmap veils the other rows with one element.
    expect(elHm.querySelectorAll("svg [data-plotomics-veil]")).toHaveLength(1);
    // One message carried the selection, to every plot.
    const selections = sent.filter((m) => m.channel === "select");
    expect(selections).toHaveLength(1);
    const keys = (selections[0] as { keys: string[] }).keys;
    expect(keys).toHaveLength(rows.length);
  });
});
