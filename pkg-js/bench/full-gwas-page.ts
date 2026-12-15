/**
 * The page of bench/full-gwas.mjs: the whole GWAS as a Manhattan plot,
 * timed as the Manhattan case of genome.bench.ts.
 */
import { leadVariants } from "../dev/real-data.js";
import { createGenome } from "../src/components/genome.js";
import { renderer, runCase } from "./harness.js";

async function main() {
  const meta = await (await fetch("/meta.json")).json();
  const [codes, pos, nlp] = await Promise.all(
    ["/codes", "/pos", "/nlp"].map(async (u) => (await fetch(u)).arrayBuffer()),
  );
  const code = new Uint8Array(codes as ArrayBuffer);
  const start = new Uint32Array(pos as ArrayBuffer);
  const value = new Float32Array(nlp as ArrayBuffer);
  const names = meta.chromosomes as string[];
  const chrom: string[] = new Array(code.length);
  for (let i = 0; i < code.length; i += 1) {
    chrom[i] = names[code[i] as number] as string;
  }
  const leads = leadVariants(chrom, start, value);
  const data = {
    columns: { chrom, start, value },
    meta: {
      labelChrom: leads.map((i) => chrom[i]),
      labelPos: leads.map((i) => start[i]),
      labelText: leads.map(
        (i) => `${chrom[i]}:${(start[i] as number).toLocaleString("en-US")}`,
      ),
      labelValue: leads.map((i) => value[i]),
    },
  };
  const result = await runCase({
    plot: "Manhattan plot",
    size: `${code.length.toLocaleString("en-US")} variants, ${leads.length} labelled`,
    width: 1200,
    height: 520,
    make: (el) =>
      createGenome(el, {
        data,
        options: {
          kind: "points",
          assembly: "hg38",
          pointSize: 3,
          refLines: [{ y: -Math.log10(5e-8), label: "p = 5e-8" }],
          xLabel: "chromosome",
          yLabel: "-log10 p",
          title: "Type 2 diabetes GWAS, every variant",
        },
      }),
    minVertices: code.length / 2,
    zoom: true,
    pan: true,
    hover: true,
    hoverBand: [0.75, 0.97],
    zoomBeforePan: 6,
    destroy: (p) => p.destroy(),
  });
  (window as { result?: unknown }).result = {
    ...result,
    renderer: renderer().renderer,
  };
}

main().catch((e) => {
  (window as { result?: unknown }).result = { error: String(e) };
});
