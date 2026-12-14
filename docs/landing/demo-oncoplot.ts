import { lamlOncoplot, loadLaml } from "../../pkg-js/dev/real-data.js";
import { createOncoplot } from "../../pkg-js/src/components/oncoplot.js";
import type { DemoMount } from "./demo-types.js";

/**
 * The 20 most mutated genes of TCGA LAML by its 200 patients: at the
 * desktop size of the demo, the oncoplot names every gene up to 24 genes
 * and thins the names past that.
 */
export const mount: DemoMount = async (el, ctx) => {
  const { data, options } = lamlOncoplot(await loadLaml(), 20);
  return createOncoplot(el, {
    data,
    options: { ...options, theme: ctx.theme },
  });
};
