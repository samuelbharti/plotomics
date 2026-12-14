import { airwayVolcano, loadAirway } from "../../pkg-js/dev/real-data.js";
import { createVolcano } from "../../pkg-js/src/components/volcano.js";
import type { DemoMount } from "./demo-types.js";

/** The airway genes, dexamethasone against untreated, top 20 labelled. */
export const mount: DemoMount = async (el, ctx) => {
  const { data, options } = airwayVolcano(await loadAirway(), 20);
  return createVolcano(el, { data, options: { ...options, theme: ctx.theme } });
};
