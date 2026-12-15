/**
 * The network, drawn on the GPU: two copies of the PBMC 3k neighbour
 * graph woven together, 5,276 cells, laid out with 150 ForceAtlas2
 * iterations. The layout runs in the first draw and is timed alone too.
 * Peak memory: under 0.1 GB in the page.
 */
import { describe, it } from "vitest";
import pbmcFile from "../../docs/data/pbmc.json";
import { type Pbmc, cellGraphScale } from "../dev/real-data.js";
import { buildGraph, runForceAtlas2 } from "../src/components/network-core.js";
import { createNetwork } from "../src/components/network.js";
import { runCase } from "./harness.js";
import { record } from "./record.js";

const pbmc = pbmcFile as unknown as Pbmc;

describe("network on the GPU", () => {
  it("network, 5,276 nodes", async () => {
    const plot = cellGraphScale(pbmc, 2);
    const nodes = plot.data.columns.id?.length ?? 0;
    const edges = plot.data.columns.source?.length ?? 0;
    const r = await runCase({
      plot: "network",
      size: `${nodes.toLocaleString("en-US")} nodes, ${edges.toLocaleString("en-US")} edges`,
      width: 1000,
      height: 700,
      make: (el) => createNetwork(el, plot),
      minVertices: nodes,
      zoom: true,
      pan: true,
      hover: true,
      zoomBeforePan: 4,
      extra: () => {
        const { graph } = buildGraph(plot.data, {
          defaultNodeColor: "#999999",
          defaultEdgeColor: "#cccccc",
          defaultNodeSize: 4,
          colorFor: () => "#999999",
        });
        const t = performance.now();
        runForceAtlas2(graph, plot.options.iterations ?? 150);
        return { "layout, 150 iterations": performance.now() - t };
      },
      destroy: (p) => p.destroy(),
    });
    await record("network-5k", 50, r);
  });

  it("network, 5,276 nodes with their positions given", async () => {
    // The same graph with the positions of one layout, so the first draw
    // is the drawing alone.
    const plot = cellGraphScale(pbmc, 2);
    const { graph } = buildGraph(plot.data, {
      defaultNodeColor: "#999999",
      defaultEdgeColor: "#cccccc",
      defaultNodeSize: 4,
      colorFor: () => "#999999",
    });
    runForceAtlas2(graph, plot.options.iterations ?? 150);
    const ids = plot.data.columns.id as string[];
    const x = new Float64Array(ids.length);
    const y = new Float64Array(ids.length);
    ids.forEach((id, i) => {
      x[i] = graph.getNodeAttribute(id, "x") as number;
      y[i] = graph.getNodeAttribute(id, "y") as number;
    });
    const data = { ...plot.data, columns: { ...plot.data.columns, x, y } };
    const nodes = ids.length;
    const r = await runCase({
      plot: "network, positions given",
      size: `${nodes.toLocaleString("en-US")} nodes, ${(plot.data.columns.source?.length ?? 0).toLocaleString("en-US")} edges`,
      width: 1000,
      height: 700,
      make: (el) => createNetwork(el, { data, options: plot.options }),
      minVertices: nodes,
      zoom: true,
      pan: true,
      hover: true,
      zoomBeforePan: 4,
      destroy: (p) => p.destroy(),
    });
    await record("network-5k-positions", 51, r);
  });
});
