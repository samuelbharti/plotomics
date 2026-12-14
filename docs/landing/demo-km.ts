import { lamlSurvival, loadLaml } from "../../pkg-js/dev/real-data.js";
import { createKm } from "../../pkg-js/src/components/km.js";
import type { DemoMount } from "./demo-types.js";

/** Overall survival of TCGA LAML by FAB subtype, with a risk table. */
export const mount: DemoMount = async (el, ctx) => {
  const { data, options } = lamlSurvival(await loadLaml());
  return createKm(el, { data, options: { ...options, theme: ctx.theme } });
};
