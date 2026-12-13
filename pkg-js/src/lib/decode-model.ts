import { decodeColumns, type BufferSchema, type PlotomicsData } from "../core/index.js";

/**
 * Turn whatever a host model carries into a single {@link PlotomicsData}.
 *
 * Two transports meet here:
 *  - Binary (Python/anywidget): a `buffer` (DataView) and a `schema` that
 *    describes the packed numeric columns, decoded into typed arrays (as
 *    views of the buffer where a column is aligned, else as a copy). The optional `data.columns` carries string columns and
 *    overrides, and `meta` carries scalars.
 *  - JSON (R/htmlwidgets): `data.columns` already holds plain arrays.
 */
export function decodeModelData(input: {
  buffer?: ArrayBuffer | DataView | Uint8Array | null;
  schema?: BufferSchema | null;
  data?: { columns?: Record<string, unknown>; meta?: Record<string, unknown> } | null;
}): PlotomicsData {
  const columns: PlotomicsData["columns"] = {};

  if (input.buffer && input.schema && input.schema.columns?.length) {
    Object.assign(columns, decodeColumns(input.buffer, input.schema));
  }

  // JSON columns (string columns, or the whole dataset on the R path) merge in
  // and win over nothing — binary numeric columns and JSON columns coexist.
  const jsonCols = input.data?.columns;
  if (jsonCols) {
    for (const [k, v] of Object.entries(jsonCols)) {
      if (Array.isArray(v)) columns[k] = v as number[] | string[];
    }
  }

  return { columns, meta: input.data?.meta ?? {} };
}
