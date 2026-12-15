import {
  decodeColumns,
  type BufferSchema,
  type ColumnSpec,
  type PlotomicsData,
} from "../core/index.js";

/**
 * Turn whatever a host model carries into a single {@link PlotomicsData}.
 *
 * Two transports meet here:
 *  - Binary (Python/anywidget): a `buffer` (DataView) and a `schema` that
 *    describes the packed numeric columns, decoded into typed arrays (as
 *    views of the buffer where a column is aligned, else as a copy). The
 *    optional `data.columns` carries string columns and overrides, and
 *    `meta` carries scalars.
 *  - JSON (R/htmlwidgets): `data.columns` already holds plain arrays. R
 *    sends large vectors as binary too; `decodeHtmlwidgetData()` decodes
 *    them with this function.
 */
export function decodeModelData(input: {
  buffer?: ArrayBuffer | DataView | Uint8Array | null;
  schema?: BufferSchema | null;
  data?: {
    columns?: Record<string, unknown>;
    meta?: Record<string, unknown>;
  } | null;
}): PlotomicsData {
  const columns: PlotomicsData["columns"] = {};

  if (input.buffer && input.schema && input.schema.columns?.length) {
    Object.assign(columns, decodeColumns(input.buffer, input.schema));
  }

  // JSON columns (text columns, and the columns R sends as JSON) merge in, so
  // binary numeric columns and JSON columns coexist.
  const jsonCols = input.data?.columns;
  if (jsonCols) {
    for (const [k, v] of Object.entries(jsonCols)) {
      if (Array.isArray(v)) columns[k] = v as number[] | string[];
    }
  }

  return { columns, meta: input.data?.meta ?? {} };
}

/**
 * Where the R (htmlwidgets) payload keeps the vectors it sends as binary:
 * one {@link ColumnSpec} list for the data columns, one for `meta` entries,
 * and one for text columns sent as numbered levels. A text value is the
 * number of its level, counted from 1, with 0 for a missing value.
 */
export interface HtmlwidgetSchema {
  columns?: ColumnSpec[];
  meta?: ColumnSpec[];
  text?: (ColumnSpec & { levels: (string | null)[] })[];
}

/** The bytes of a base64 string. */
export function decodeBase64(text: string): Uint8Array {
  const native = (
    Uint8Array as unknown as { fromBase64?: (s: string) => Uint8Array }
  ).fromBase64;
  if (typeof native === "function") return native(text);
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * The data of an R (htmlwidgets) payload. R sends a large numeric vector as
 * bytes: all of them end to end in one base64 string, `buffer`, which
 * `schema` describes. They are decoded here into typed arrays, the way
 * {@link decodeModelData} decodes the buffer Python sends, and text sent as
 * numbered levels goes back to text, with null for a missing value. A
 * missing number arrives as NaN, which every plot reads as it reads the
 * null of JSON. Without a buffer, `data` is returned as it came.
 */
export function decodeHtmlwidgetData(x: {
  data?: {
    columns?: Record<string, unknown>;
    meta?: Record<string, unknown>;
  } | null;
  buffer?: string | null;
  schema?: HtmlwidgetSchema | null;
}): PlotomicsData {
  if (typeof x.buffer !== "string" || !x.schema) {
    return (x.data ?? { columns: {} }) as PlotomicsData;
  }
  const bytes = decodeBase64(x.buffer);
  const { columns, meta } = decodeModelData({
    buffer: bytes,
    schema: { columns: x.schema.columns ?? [] },
    data: x.data,
  });
  for (const spec of x.schema.text ?? []) {
    const codes = decodeColumns(bytes, { columns: [spec] })[spec.name];
    const levels = spec.levels ?? [];
    const out = new Array<string | null>(spec.length);
    for (let i = 0; i < spec.length; i += 1) {
      const c = codes?.[i] ?? 0;
      out[i] = c > 0 && c <= levels.length ? (levels[c - 1] ?? null) : null;
    }
    columns[spec.name] = out as string[];
  }
  const metaSpecs = x.schema.meta ?? [];
  if (metaSpecs.length === 0) return { columns, meta };
  return {
    columns,
    meta: { ...meta, ...decodeColumns(bytes, { columns: metaSpecs }) },
  };
}
