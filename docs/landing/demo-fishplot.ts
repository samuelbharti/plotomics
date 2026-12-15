import { aml1Fishplot, loadClones } from "../../pkg-js/dev/real-data.js";
import { createFishplot } from "../../pkg-js/src/components/fishplot.js";
import type { DemoMount } from "./demo-types.js";

/** The clones of AML1, with the genes of their driver mutations. */
export const mount: DemoMount = async (el, ctx) => {
  const { data, options } = aml1Fishplot(await loadClones());
  return createFishplot(el, {
    data,
    options: { ...options, theme: ctx.theme },
  });
};
