import { afterEach, describe, expect, it } from "vitest";
import { createClustermap } from "../../src/components/clustermap.js";
import { createEmbedding } from "../../src/components/embedding.js";
import { createHeatmap } from "../../src/components/heatmap.js";
import { createHic } from "../../src/components/hic.js";
import { createVolcano } from "../../src/components/volcano.js";
import type {
  ColumnSpec,
  PlotomicsData,
  PlotomicsFactory,
} from "../../src/core/index.js";
import type { HtmlwidgetSchema } from "../../src/lib/decode-model.js";
import { registerComponent } from "../../src/lib/umd.js";

// R payloads at omics scale, with their numbers as bytes in one base64
// string, as R sends them: an embedding of 500k cells in 40 clusters (the
// cluster names as numbered levels), a volcano of 200k genes, a 1000 x 1000
// heatmap, a 2000 x 200 clustermap clustered by column and a 1024 x 1024
// Hi-C matrix. Each goes through the htmlwidgets binding, which has to hand
// the plot typed arrays with the values sent, draw it, and take new data.

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Typed = Float32Array | Float64Array | Uint8Array | Int16Array;
const DTYPES = new Map<unknown, ColumnSpec["dtype"]>([
  [Float32Array, "float32"],
  [Float64Array, "float64"],
  [Uint8Array, "uint8"],
  [Int16Array, "int16"],
]);

/** Base64 of some bytes. */
function base64(bytes: Uint8Array): string {
  const native = (bytes as unknown as { toBase64?: () => string }).toBase64;
  if (typeof native === "function") return native.call(bytes);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

/**
 * A payload as R writes it: the typed arrays end to end, each start a
 * multiple of 8 bytes, as base64, with a schema of where each one starts.
 */
function rPayload(
  numeric: Record<string, Typed>,
  json: Record<string, unknown>,
  meta: Record<string, unknown>,
  text: Record<string, { codes: Uint8Array; levels: string[] }> = {},
  options: Record<string, unknown> = {},
) {
  const parts: [string, keyof HtmlwidgetSchema, Typed, string[]?][] = [
    ...Object.entries(numeric).map(
      ([k, v]) => [k, "columns", v] as [string, "columns", Typed],
    ),
    ...Object.entries(text).map(
      ([k, v]) =>
        [k, "text", v.codes, v.levels] as [string, "text", Typed, string[]],
    ),
  ];
  let size = 0;
  for (const [, , v] of parts) size = Math.ceil(size / 8) * 8 + v.byteLength;
  const bytes = new Uint8Array(size);
  const schema: HtmlwidgetSchema = { columns: [], meta: [], text: [] };
  let offset = 0;
  for (const [name, section, v, levels] of parts) {
    offset = Math.ceil(offset / 8) * 8;
    bytes.set(new Uint8Array(v.buffer, v.byteOffset, v.byteLength), offset);
    const spec = {
      name,
      dtype: DTYPES.get(v.constructor) as ColumnSpec["dtype"],
      length: v.length,
      byteOffset: offset,
    };
    if (section === "text")
      schema.text?.push({ ...spec, levels: levels ?? [] });
    else schema.columns?.push(spec);
    offset += v.byteLength;
  }
  return {
    data: { columns: json, meta },
    options,
    buffer: base64(bytes),
    schema,
  };
}

/** A seeded uniform generator, and normal values from it. */
function normals(seed: number) {
  let s = seed >>> 0;
  const uniform = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  return () =>
    Math.sqrt(-2 * Math.log(Math.max(uniform(), 1e-12))) *
    Math.cos(2 * Math.PI * uniform());
}

function matrix(n: number, seed: number) {
  const g = normals(seed);
  const values = new Float32Array(n);
  for (let i = 0; i < n; i += 1) values[i] = g();
  return values;
}

const labels = (n: number, prefix: string) =>
  Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);

type Binding = {
  factory(
    el: HTMLElement,
    w: number,
    h: number,
  ): {
    renderValue(x: unknown): void;
    resize(w: number, h: number): void;
  };
};

/** The data each plot was handed, by the name it was registered under. */
const handed: Record<string, PlotomicsData[]> = {};
function register(name: string, create: PlotomicsFactory<never>) {
  handed[name] = [];
  registerComponent(name, (el, initial) => {
    if (initial.data) handed[name]?.push(initial.data);
    const inst = (create as PlotomicsFactory<Record<string, unknown>>)(
      el,
      initial,
    );
    const setData = inst.setData.bind(inst);
    inst.setData = (data: PlotomicsData) => {
      handed[name]?.push(data);
      setData(data);
    };
    return inst;
  });
}

function render(name: string, payload: unknown) {
  const el = document.createElement("div");
  el.style.cssText = "position:absolute;left:0;top:0;width:620px;height:460px;";
  document.body.appendChild(el);
  const binding = (
    window as unknown as { plotomics: { htmlwidget(n: string): Binding } }
  ).plotomics
    .htmlwidget(name)
    .factory(el, 620, 460);
  binding.renderValue(payload);
  return { el, binding };
}

/** The text of the tooltip after a pointer move to a point in the plot. */
function hover(el: HTMLElement, x: number, y: number): string {
  const r = el.getBoundingClientRect();
  (el.querySelector("canvas") ?? el).dispatchEvent(
    new MouseEvent("mousemove", {
      clientX: r.left + x,
      clientY: r.top + y,
      bubbles: true,
    }),
  );
  const tip = Array.from(el.querySelectorAll("div")).find(
    (c) => (c as HTMLElement).style.opacity === "1",
  );
  return tip?.textContent ?? "";
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("R binary payloads at scale", () => {
  it("draws an embedding of 500k cells in 40 clusters and takes new data", async () => {
    register("scale-embedding", createEmbedding);
    const n = 500_000;
    const g = normals(3);
    const x = new Float32Array(n);
    const y = new Float32Array(n);
    const codes = new Uint8Array(n);
    for (let i = 0; i < n; i += 1) {
      const c = i % 40;
      x[i] = (c % 8) * 10 + g();
      y[i] = Math.floor(c / 8) * 10 + g();
      codes[i] = c + 1;
    }
    const levels = labels(40, "cluster ");
    const payload = rPayload({ x, y }, {}, {}, { color: { codes, levels } });
    const { el, binding } = render("scale-embedding", payload);
    await wait(300);
    const data = handed["scale-embedding"]?.[0] as PlotomicsData;
    expect(data.columns.x).toBeInstanceOf(Float32Array);
    expect(data.columns.x).toEqual(x);
    const color = data.columns.color as string[];
    expect(color).toHaveLength(n);
    expect(color[0]).toBe("cluster 1");
    expect(color[n - 1]).toBe("cluster 40");
    // The legend names the clusters sent as levels: 20 of them, and the
    // count of the rest.
    expect(el.textContent).toContain("cluster 20");
    expect(el.textContent).toContain("+20 more");
    binding.renderValue(payload);
    binding.resize(500, 400);
    expect(handed["scale-embedding"]).toHaveLength(2);
  });

  it("draws a volcano of 200k genes", async () => {
    register("scale-volcano", createVolcano);
    const n = 200_000;
    const gx = normals(5);
    const x = new Float32Array(n);
    const y = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      x[i] = gx() * 2;
      y[i] = Math.abs(gx()) * 4;
    }
    const payload = rPayload(
      { x, y },
      { label: labels(n, "G") },
      {},
      {},
      { labelTopN: 10 },
    );
    const { el } = render("scale-volcano", payload);
    await wait(300);
    const data = handed["scale-volcano"]?.[0] as PlotomicsData;
    expect(data.columns.y).toEqual(y);
    // Top-hit labels come from the decoded values.
    const shown = Array.from(el.querySelectorAll("svg text")).map(
      (t) => t.textContent,
    );
    expect(shown.some((t) => /^G\d+$/.test(t ?? ""))).toBe(true);
  });

  for (const [name, create, n] of [
    ["heatmap", createHeatmap, 1000],
    ["hic", createHic, 1024],
  ] as const) {
    it(`draws a ${n} x ${n} ${name} and shows the sent value on hover`, async () => {
      register(`scale-${name}`, create as PlotomicsFactory<never>);
      const values = matrix(n * n, 7);
      const meta = name === "hic" ? { n } : { nrows: n, ncols: n };
      const { el } = render(`scale-${name}`, rPayload({ values }, {}, meta));
      await wait(200);
      const data = handed[`scale-${name}`]?.[0] as PlotomicsData;
      expect(data.columns.values).toBeInstanceOf(Float32Array);
      expect(data.columns.values).toEqual(values);
      expect(hover(el, 250, 200)).toMatch(/-?\d/);
    });
  }

  it("draws a 2000 x 200 clustermap clustered by column", async () => {
    register("scale-clustermap", createClustermap);
    const rows = 2000;
    const cols = 200;
    const values = matrix(rows * cols, 11);
    const payload = rPayload(
      { values },
      {},
      {
        nrows: rows,
        ncols: cols,
        rowLabels: labels(rows, "g"),
        colLabels: labels(cols, "s"),
      },
      {},
      { clusterRows: false, clusterCols: true },
    );
    const { el } = render("scale-clustermap", payload);
    await wait(500);
    const data = handed["scale-clustermap"]?.[0] as PlotomicsData;
    expect(data.columns.values).toEqual(values);
    expect(hover(el, 250, 250)).toMatch(/g\d+ × s\d+/);
  });
});
