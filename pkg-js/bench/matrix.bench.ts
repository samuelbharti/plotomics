/**
 * The heatmap and the Hi-C map, both drawn on the GPU: the correlation of
 * 1,000 PBMC 3k cells with each other over the 49 panel genes, and the
 * HFF Micro-C map with each of its 512 bins cut in two, 1,024 x 1,024.
 * Peak memory: under 0.1 GB in the page.
 */
import { beforeAll, describe, it } from "vitest";
import hicRegion from "../../docs/data/hic.json";
import pbmcFile from "../../docs/data/pbmc.json";
import {
  type HicRegion,
  type Pbmc,
  cellCorrelation,
  contactMap,
} from "../dev/real-data.js";
import { createHeatmap } from "../src/components/heatmap.js";
import { createHic } from "../src/components/hic.js";
import { runCase } from "./harness.js";
import { record } from "./record.js";

const pbmc = pbmcFile as unknown as Pbmc;
let panel: Float32Array;
let counts: Uint16Array;
beforeAll(async () => {
  const { default: p } = await import("../../docs/data/pbmc-panel.f32?url");
  panel = new Float32Array(await (await fetch(p)).arrayBuffer());
  const { default: c } = await import("../../docs/data/hic-counts.u16?url");
  counts = new Uint16Array(await (await fetch(c)).arrayBuffer());
});

describe("matrices on the GPU", () => {
  it("heatmap, 1,000 x 1,000", async () => {
    const plot = cellCorrelation(pbmc, panel, 1000);
    const r = await runCase({
      plot: "heatmap",
      size: "1,000 x 1,000 cells",
      width: 1000,
      height: 800,
      make: (el) => createHeatmap(el, plot),
      minVertices: 3,
      zoom: true,
      pan: true,
      hover: true,
      zoomBeforePan: 6,
      destroy: (p) => p.destroy(),
    });
    await record("heatmap-1000", 30, r);
  });

  it("Hi-C map, 1,024 x 1,024", async () => {
    const plot = contactMap(
      { region: hicRegion as unknown as HicRegion, counts },
      2,
    );
    const r = await runCase({
      plot: "Hi-C map",
      size: "1,024 x 1,024 bins",
      width: 900,
      height: 800,
      make: (el) => createHic(el, plot),
      minVertices: 3,
      zoom: true,
      pan: true,
      hover: true,
      zoomBeforePan: 6,
      destroy: (p) => p.destroy(),
    });
    await record("hic-1024", 40, r);
  });
});
