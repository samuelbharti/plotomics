import { gwasManhattan, loadGwas } from "../../pkg-js/dev/real-data.js";
import { createGenome } from "../../pkg-js/src/components/genome.js";
import type { DemoMount } from "./demo-types.js";

/** The type 2 diabetes GWAS of GCST90468151, on the whole genome. */
export const mount: DemoMount = async (el, ctx) => {
  const { data, options } = gwasManhattan(await loadGwas());
  return createGenome(el, { data, options: { ...options, theme: ctx.theme } });
};
