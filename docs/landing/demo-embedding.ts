import { loadPbmc, pbmcCells } from "../../pkg-js/dev/real-data.js";
import { createEmbedding } from "../../pkg-js/src/components/embedding.js";
import type { DemoMount } from "./demo-types.js";

/** The 2,638 cells of PBMC 3k on their UMAP, coloured by cell type. */
export const mount: DemoMount = async (el, ctx) => {
  const { data, options } = pbmcCells(await loadPbmc());
  return createEmbedding(el, {
    data,
    options: {
      ...options,
      theme: ctx.theme,
      onSelect: (rows) =>
        ctx.say(
          rows.length > 0
            ? `${rows.length.toLocaleString("en-US")} cells selected.`
            : null,
        ),
    },
  });
};
