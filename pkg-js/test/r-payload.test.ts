import { afterEach, describe, expect, it, vi } from "vitest";
import {
  decodeBase64,
  decodeHtmlwidgetData,
  type HtmlwidgetSchema,
} from "../src/lib/decode-model.js";

// A payload as R's bv_binary_payload() writes it for
//   columns = list(x = c(1.5, NA, -2, Inf), n = c(3L, -400L, 7L, 0L),
//                  g = c("b", "a", NA, "b"), label = c("p", "q", "r", "s")),
//   meta = list(grid = c(0.1, 0.2, 0.3, 0.4))
// for the violin plot (whose grid goes as float64), at 4 values or more.
const fromR = {
  data: { columns: { label: ["p", "q", "r", "s"] }, meta: {} },
  buffer:
    "AADAPwAAwH8AAADAAADAfwMAcP4HAAAAAQIAAQAAAACamZmZmZm5P5qZmZmZmck/MzMzMzMz0z+amZmZmZnZPw==",
  schema: {
    columns: [
      { name: "x", dtype: "float32", length: 4, byteOffset: 0 },
      { name: "n", dtype: "int16", length: 4, byteOffset: 16 },
    ],
    meta: [{ name: "grid", dtype: "float64", length: 4, byteOffset: 32 }],
    text: [
      {
        name: "g",
        dtype: "uint8",
        length: 4,
        byteOffset: 24,
        levels: ["b", "a"],
      },
    ],
  } satisfies HtmlwidgetSchema,
};

/** Base64 of some bytes, for payloads built in a test. */
function base64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("decodeBase64", () => {
  it("gives the bytes of a base64 string", () => {
    const bytes = new Uint8Array([0, 1, 127, 128, 200, 255]);
    expect(Array.from(decodeBase64(base64(bytes)))).toEqual(Array.from(bytes));
    expect(decodeBase64("").length).toBe(0);
  });

  it("decodes without Uint8Array.fromBase64, as older browsers have it", () => {
    const ctor = Uint8Array as unknown as { fromBase64?: unknown };
    const native = ctor.fromBase64;
    ctor.fromBase64 = undefined;
    try {
      expect(Array.from(decodeBase64("AAEC/w=="))).toEqual([0, 1, 2, 255]);
    } finally {
      ctor.fromBase64 = native;
    }
  });

  it("uses Uint8Array.fromBase64 where the browser has it", () => {
    const ctor = Uint8Array as unknown as {
      fromBase64?: (s: string) => Uint8Array;
    };
    const native = ctor.fromBase64;
    const seen: string[] = [];
    ctor.fromBase64 = (s: string) => {
      seen.push(s);
      return new Uint8Array([9]);
    };
    try {
      expect(Array.from(decodeBase64("CQ=="))).toEqual([9]);
      expect(seen).toEqual(["CQ=="]);
    } finally {
      ctor.fromBase64 = native;
    }
  });
});

describe("decodeHtmlwidgetData", () => {
  it("decodes the vectors R sends as binary", () => {
    const data = decodeHtmlwidgetData(fromR);
    const x = data.columns.x as Float32Array;
    expect(x).toBeInstanceOf(Float32Array);
    // NA and Inf arrive as NaN, as JSON sends both as null.
    expect(Array.from(x)).toEqual([1.5, Number.NaN, -2, Number.NaN]);
    const n = data.columns.n as Int16Array;
    expect(n).toBeInstanceOf(Int16Array);
    expect(Array.from(n)).toEqual([3, -400, 7, 0]);
    // Text sent as numbered levels comes back as text, NA as null.
    expect(data.columns.g).toEqual(["b", "a", null, "b"]);
    // A column sent as JSON is kept.
    expect(data.columns.label).toEqual(["p", "q", "r", "s"]);
    const grid = data.meta?.grid as Float64Array;
    expect(grid).toBeInstanceOf(Float64Array);
    expect(Array.from(grid)).toEqual([0.1, 0.2, 0.3, 0.4]);
  });

  it("reads each column in place, without a copy", () => {
    const data = decodeHtmlwidgetData(fromR);
    const x = data.columns.x as Float32Array;
    const grid = data.meta?.grid as Float64Array;
    expect(grid.buffer).toBe(x.buffer);
    expect(grid.byteOffset).toBe(32);
  });

  it("keeps the meta entries sent as JSON next to the binary ones", () => {
    const data = decodeHtmlwidgetData({
      ...fromR,
      data: { columns: fromR.data.columns, meta: { features: ["A"], n: 2 } },
    });
    expect(data.meta?.features).toEqual(["A"]);
    expect(data.meta?.n).toBe(2);
    expect(Array.from(data.meta?.grid as Float64Array)).toEqual([
      0.1, 0.2, 0.3, 0.4,
    ]);
  });

  it("returns the data as it came when nothing went as binary", () => {
    const data = { columns: { x: [1, null, 3] }, meta: { n: 3 } };
    expect(decodeHtmlwidgetData({ data })).toBe(data);
    expect(decodeHtmlwidgetData({ data, buffer: null, schema: null })).toBe(
      data,
    );
  });

  it("turns a level number out of range into null", () => {
    const codes = new Uint16Array([1, 3, 0, 2]);
    const data = decodeHtmlwidgetData({
      data: { columns: {}, meta: {} },
      buffer: base64(new Uint8Array(codes.buffer)),
      schema: {
        text: [
          {
            name: "g",
            dtype: "uint16",
            length: 4,
            byteOffset: 0,
            levels: ["a", "b"],
          },
        ],
      },
    });
    expect(data.columns.g).toEqual(["a", null, null, "b"]);
  });

  it("throws when a vector reads past the bytes sent", () => {
    expect(() =>
      decodeHtmlwidgetData({
        data: { columns: {} },
        buffer: "AAAAAA==",
        schema: {
          columns: [{ name: "x", dtype: "float64", length: 1, byteOffset: 0 }],
        },
      }),
    ).toThrow(/exceeds buffer/);
  });
});
