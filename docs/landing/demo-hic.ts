import { contactMap, loadHic } from "../../pkg-js/dev/real-data.js";
import { createHic } from "../../pkg-js/src/components/hic.js";
import type { DemoMount } from "./demo-types.js";

/** Micro-C of HFF cells: 5.12 Mb of chr17 in 10 kb bins. */
export const mount: DemoMount = async (el, ctx) => {
  const { data, options } = contactMap(await loadHic());
  return createHic(el, { data, options: { ...options, theme: ctx.theme } });
};
