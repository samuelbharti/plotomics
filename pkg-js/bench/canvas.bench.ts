/**
 * Two plots drawn on canvas, for contrast: the oncoplot of 1,200 patients
 * drawn from TCGA LAML over its 60 genes, and the clustermap of the 49
 * panel genes over the 2,638 PBMC 3k cells, clustered within each cell
 * type. They do not zoom; the first draw and the hover are timed.
 * Peak memory: under 0.1 GB in the page.
 */
import { beforeAll, describe, it } from "vitest";
import lamlFile from "../../docs/data/laml.json";
import pbmcFile from "../../docs/data/pbmc.json";
import {
  type Laml,
  type Pbmc,
  cellClustermap,
  cohortScale,
} from "../dev/real-data.js";
import { createClustermap } from "../src/components/clustermap.js";
import { createOncoplot } from "../src/components/oncoplot.js";
import { runCase } from "./harness.js";
import { record } from "./record.js";

const pbmc = pbmcFile as unknown as Pbmc;
let panel: Float32Array;
beforeAll(async () => {
  const { default: p } = await import("../../docs/data/pbmc-panel.f32?url");
  panel = new Float32Array(await (await fetch(p)).arrayBuffer());
});

describe("plots on canvas", () => {
  it("oncoplot, 1,200 patients", async () => {
    const plot = cohortScale(lamlFile as unknown as Laml, 1200);
    const r = await runCase({
      plot: "oncoplot (canvas)",
      size: "1,200 patients x 60 genes",
      width: 1200,
      height: 800,
      make: (el) => createOncoplot(el, plot),
      hover: true,
      destroy: (p) => p.destroy(),
    });
    await record("oncoplot-1200", 70, r);
  });

  it("clustermap, 49 genes x 2,638 cells", async () => {
    const plot = cellClustermap(pbmc, panel);
    const r = await runCase({
      plot: "clustermap (canvas)",
      size: "49 genes x 2,638 cells, clustered",
      width: 1200,
      height: 700,
      make: (el) => createClustermap(el, plot),
      hover: true,
      destroy: (p) => p.destroy(),
    });
    await record("clustermap-pbmc", 80, r);
  });
});
