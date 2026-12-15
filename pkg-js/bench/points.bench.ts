/**
 * The volcano and the embedding, both drawn on the GPU: 200,000 genes
 * drawn from the airway result with jitter, and 500,000 and 1,000,000
 * cells drawn from the PBMC 3k UMAP with jitter, by cell type.
 * Peak memory: about 0.4 GB in the page, for the 1,000,000 cells.
 */
import { describe, it } from "vitest";
import airwayFile from "../../docs/data/airway.json";
import pbmcFile from "../../docs/data/pbmc.json";
import {
  type Airway,
  type Pbmc,
  cellsScale,
  volcanoScale,
} from "../dev/real-data.js";
import { createEmbedding } from "../src/components/embedding.js";
import { createVolcano } from "../src/components/volcano.js";
import { runCase } from "./harness.js";
import { record } from "./record.js";

const airway = airwayFile as unknown as Airway;
const pbmc = pbmcFile as unknown as Pbmc;

describe("points on the GPU", () => {
  it("volcano, 200,000 genes", async () => {
    const plot = volcanoScale(airway, 200_000);
    const r = await runCase({
      plot: "volcano",
      size: "200,000 genes",
      width: 1000,
      height: 700,
      make: (el) => createVolcano(el, plot),
      minVertices: 100_000,
      zoom: true,
      pan: true,
      hover: true,
      zoomBeforePan: 6,
      destroy: (p) => p.destroy(),
    });
    await record("volcano-200k", 10, r);
  });

  for (const [n, size, key, order] of [
    [500_000, "500,000 cells", "embedding-500k", 20],
    [1_000_000, "1,000,000 cells", "embedding-1m", 21],
  ] as const) {
    it(`embedding, ${size}`, async () => {
      const plot = cellsScale(pbmc, n);
      const r = await runCase({
        plot: "embedding",
        size,
        width: 1000,
        height: 700,
        make: (el) => createEmbedding(el, plot),
        minVertices: n / 2,
        zoom: true,
        pan: true,
        hover: true,
        zoomBeforePan: 6,
        destroy: (p) => p.destroy(),
      });
      await record(key, order, r);
    });
  }
});
