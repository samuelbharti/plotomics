import { loadPbmc, neighbourGraph } from "../../pkg-js/dev/real-data.js";
import { createNetwork } from "../../pkg-js/src/components/network.js";
import type { DemoMount } from "./demo-types.js";

/** The neighbour graph of the PBMC 3k cells, placed on their UMAP. */
export const mount: DemoMount = async (el, ctx) => {
  const { data, options } = neighbourGraph(await loadPbmc());
  return createNetwork(el, {
    data,
    options: {
      ...options,
      theme: ctx.theme,
      onSelect: (node) =>
        ctx.say(node === null ? null : `Cell ${node} selected.`),
    },
  });
};
