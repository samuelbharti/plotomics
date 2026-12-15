/**
 * The Manhattan plot, its points drawn on the GPU: 1,000,000 variants
 * drawn from the type 2 diabetes GWAS extract again, each moved by about
 * 50 kb and its -log10 p by about 5%, the lead variant of each locus
 * labelled.
 * Peak memory: about 0.3 GB in the page.
 */
import { beforeAll, describe, it } from "vitest";
import gwasMeta from "../../docs/data/gwas-t2d.json";
import {
  type Gwas,
  type GwasMeta,
  leadVariants,
  manhattanScale,
  readGwas,
} from "../dev/real-data.js";
import { createGenome } from "../src/components/genome.js";
import { runCase } from "./harness.js";
import { record } from "./record.js";

let gwas: Gwas;
beforeAll(async () => {
  const { default: url } = await import("../../docs/data/gwas-t2d.bin?url");
  gwas = readGwas(gwasMeta as GwasMeta, await (await fetch(url)).arrayBuffer());
});

describe("Manhattan plot on the GPU", () => {
  it("Manhattan plot, 1,000,000 variants", async () => {
    const plot = manhattanScale(gwas, 1_000_000);
    // The lead variant of each locus has a label, as in the demo, so each
    // frame places the labels too.
    const { chrom, start, value } = plot.data.columns as {
      chrom: string[];
      start: Float64Array;
      value: Float32Array;
    };
    const leads = leadVariants(chrom, start, value);
    plot.data.meta = {
      labelChrom: leads.map((i) => chrom[i]),
      labelPos: leads.map((i) => start[i]),
      labelText: leads.map(
        (i) => `${chrom[i]}:${(start[i] as number).toLocaleString("en-US")}`,
      ),
      labelValue: leads.map((i) => value[i]),
    };
    const r = await runCase({
      plot: "Manhattan plot",
      size: `1,000,000 variants, ${leads.length} labelled`,
      width: 1200,
      height: 520,
      make: (el) => createGenome(el, plot),
      minVertices: 500_000,
      zoom: true,
      pan: true,
      hover: true,
      // Most variants sit low, under -log10 p of 5.
      hoverBand: [0.75, 0.97],
      zoomBeforePan: 6,
      destroy: (p) => p.destroy(),
    });
    await record("manhattan-1m", 60, r);
  });
});
