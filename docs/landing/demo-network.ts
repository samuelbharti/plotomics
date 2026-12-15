import {
  loadAirway,
  loadString,
  stringNetwork,
} from "../../pkg-js/dev/real-data.js";
import { createNetwork } from "../../pkg-js/src/components/network.js";
import type { DemoMount } from "./demo-types.js";

/**
 * The STRING network of the airway genes that respond to dexamethasone,
 * coloured by log2 fold change and sized by the number of partners.
 */
export const mount: DemoMount = async (el, ctx) => {
  const [s, a] = await Promise.all([loadString(), loadAirway()]);
  const { data, options } = stringNetwork(s, a);
  return createNetwork(el, {
    data,
    options: {
      ...options,
      theme: ctx.theme,
      onSelect: (node) => ctx.say(node === null ? null : `${node} selected.`),
    },
  });
};
