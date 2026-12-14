import { lamlLollipop, loadLaml } from "../../pkg-js/dev/real-data.js";
import { createLollipop } from "../../pkg-js/src/components/lollipop.js";
import type { DemoMount } from "./demo-types.js";

/** The DNMT3A variants of TCGA LAML over the protein's domains. */
export const mount: DemoMount = async (el, ctx) => {
  const { data, options } = lamlLollipop(await loadLaml(), "DNMT3A");
  return createLollipop(el, {
    data,
    options: { ...options, theme: ctx.theme },
  });
};
