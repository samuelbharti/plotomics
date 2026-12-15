import { afterEach, describe, expect, it } from "vitest";
import { createClustermap } from "../../src/components/clustermap.js";
import { createDotplot } from "../../src/components/dotplot.js";
import { createEmbedding } from "../../src/components/embedding.js";
import { createFishplot } from "../../src/components/fishplot.js";
import { createHeatmap } from "../../src/components/heatmap.js";
import { createHic } from "../../src/components/hic.js";
import { createKm } from "../../src/components/km.js";
import { createLollipop } from "../../src/components/lollipop.js";
import { createNetwork } from "../../src/components/network.js";
import { createOncoplot } from "../../src/components/oncoplot.js";
import { createProfile } from "../../src/components/profile.js";
import { createSpatial } from "../../src/components/spatial.js";
import { createTreemap } from "../../src/components/treemap.js";
import { createUpset } from "../../src/components/upset.js";
import { createViolin } from "../../src/components/violin.js";
import { createVolcano } from "../../src/components/volcano.js";
import type {
  PlotomicsData,
  PlotomicsFactory,
  PlotomicsInstance,
} from "../../src/core/index.js";
import {
  type HtmlwidgetSchema,
  decodeHtmlwidgetData,
} from "../../src/lib/decode-model.js";
import { registerComponent } from "../../src/lib/umd.js";
import fixture from "./fixtures/r-binary-payloads.json";
import { settled } from "./plots.js";

// R sends a large numeric vector as bytes in one base64 string, and text
// with many repeats as numbered levels. Each plot below comes from R twice:
// as JSON alone, and with every vector it can send as binary sent so (the
// fixture is written by pkg-r/tests/testthat/helper-binary.R). The decoded
// data has to equal the JSON data, within float32 rounding where a column
// goes as float32, and the plot drawn from it has to be the same picture.
// The values are ones float32 holds exactly, with missing values among
// them, so the two pictures match number for number: a missing value
// arrives as null from JSON and as NaN from binary.

interface Payload {
  data: { columns: Record<string, unknown>; meta?: Record<string, unknown> };
  options: Record<string, unknown>;
  buffer?: string;
  schema?: HtmlwidgetSchema;
}
interface Case {
  widget: string;
  json: Payload;
  binary: Payload;
}
const CASES = fixture as unknown as Record<string, Case>;

const FACTORIES: Record<string, PlotomicsFactory<Record<string, unknown>>> = {
  clustermap: createClustermap,
  dotplot: createDotplot,
  embedding: createEmbedding,
  fishplot: createFishplot,
  heatmap: createHeatmap,
  hic: createHic,
  km: createKm,
  lollipop: createLollipop,
  network: createNetwork,
  oncoplot: createOncoplot,
  profile: createProfile,
  spatial: createSpatial,
  treemap: createTreemap,
  upset: createUpset,
  violin: createViolin,
  volcano: createVolcano,
} as unknown as Record<string, PlotomicsFactory<Record<string, unknown>>>;

let instances: PlotomicsInstance<unknown>[] = [];
afterEach(() => {
  for (const inst of instances) inst.destroy();
  instances = [];
  document.body.replaceChildren();
});

function container() {
  const el = document.createElement("div");
  el.style.cssText = "width:640px;height:420px;position:relative;";
  document.body.appendChild(el);
  return el;
}

/** The dtype each binary vector went as, by its place in the data. */
function dtypes(schema: HtmlwidgetSchema | undefined) {
  const out = new Map<string, string>();
  for (const s of schema?.columns ?? []) out.set(`columns.${s.name}`, s.dtype);
  for (const s of schema?.meta ?? []) out.set(`meta.${s.name}`, s.dtype);
  for (const s of schema?.text ?? []) out.set(`columns.${s.name}`, "text");
  return out;
}

/** Check one decoded vector against the same vector sent as JSON. */
function expectSame(
  where: string,
  dtype: string,
  decoded: unknown,
  json: unknown,
) {
  expect(Array.isArray(json), where).toBe(true);
  const want = json as (number | string | null)[];
  const got = decoded as ArrayLike<number | string | null>;
  expect(got.length, where).toBe(want.length);
  if (dtype === "text") {
    expect(Array.from(got), where).toEqual(want);
    return;
  }
  expect(ArrayBuffer.isView(got), where).toBe(true);
  for (let i = 0; i < want.length; i += 1) {
    const a = got[i] as number;
    const b = want[i];
    if (b === null) {
      expect(Number.isNaN(a), `${where}[${i}] is missing`).toBe(true);
    } else if (dtype === "float32") {
      expect(a, `${where}[${i}]`).toBe(Math.fround(b as number));
    } else {
      // JSON from R carries 16 significant digits.
      expect(Math.abs(a - (b as number)), `${where}[${i}]`).toBeLessThanOrEqual(
        Math.abs(b as number) * 1e-15,
      );
    }
  }
}

/**
 * An SVG export with its element ids numbered in order, so two plots that
 * draw the same picture give the same text: each instance makes ids of its
 * own.
 */
function normalised(svg: string): string {
  const ids = [...svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1] as string);
  let out = svg;
  ids.forEach((id, k) => {
    out = out.split(id).join(`id-${k}`);
  });
  return out;
}

describe("R binary payloads", () => {
  it("has a case for every plot with numeric data", () => {
    const widgets = new Set(Object.values(CASES).map((c) => c.widget));
    expect([...widgets].sort()).toEqual(Object.keys(FACTORIES).sort());
    for (const c of Object.values(CASES)) {
      expect(typeof c.binary.buffer).toBe("string");
    }
  });

  for (const [name, c] of Object.entries(CASES)) {
    it(`${name}: decodes to the data R sends as JSON`, () => {
      const data = decodeHtmlwidgetData(c.binary);
      const json = c.json.data;
      const types = dtypes(c.binary.schema);
      expect(types.size).toBeGreaterThan(0);
      expect(Object.keys(data.columns).sort()).toEqual(
        Object.keys(json.columns).sort(),
      );
      for (const [k, v] of Object.entries(json.columns)) {
        const dtype = types.get(`columns.${k}`);
        if (dtype) expectSame(`columns.${k}`, dtype, data.columns[k], v);
        else expect(data.columns[k], `columns.${k}`).toEqual(v);
      }
      expect(Object.keys(data.meta ?? {}).sort()).toEqual(
        Object.keys(json.meta ?? {}).sort(),
      );
      for (const [k, v] of Object.entries(json.meta ?? {})) {
        const dtype = types.get(`meta.${k}`);
        if (dtype) expectSame(`meta.${k}`, dtype, data.meta?.[k], v);
        else expect(data.meta?.[k], `meta.${k}`).toEqual(v);
      }
    });

    it(`${name}: draws the same from binary as from JSON`, async () => {
      const factory = FACTORIES[c.widget] as PlotomicsFactory<
        Record<string, unknown>
      >;
      const fromJson = factory(container(), {
        data: c.json.data as PlotomicsData,
        options: c.json.options,
      });
      const fromBinary = factory(container(), {
        data: decodeHtmlwidgetData(c.binary),
        options: c.binary.options,
      });
      instances.push(fromJson, fromBinary);
      await settled(c.widget);
      const a = fromJson.exportSVG?.();
      const b = fromBinary.exportSVG?.();
      expect(a).toBeTruthy();
      expect(normalised(b as string)).toBe(normalised(a as string));
    });
  }
});

describe("htmlwidgets binding", () => {
  it("hands the plot the decoded data on the first draw and on updates", () => {
    const seen: PlotomicsData[] = [];
    registerComponent("r-binary-probe", (_el, initial) => {
      if (initial.data) seen.push(initial.data);
      return {
        setData(data) {
          seen.push(data);
        },
        setOptions() {},
        resize() {},
        destroy() {},
      };
    });
    const binding = (
      window as unknown as {
        plotomics: {
          htmlwidget(n: string): {
            factory(
              el: HTMLElement,
              w: number,
              h: number,
            ): { renderValue(x: unknown): void };
          };
        };
      }
    ).plotomics
      .htmlwidget("r-binary-probe")
      .factory(container(), 640, 420);
    const c = CASES.embedding as Case;
    binding.renderValue(c.binary);
    binding.renderValue(c.binary);
    expect(seen).toHaveLength(2);
    for (const data of seen) {
      expect(data.columns.x).toBeInstanceOf(Float32Array);
      expect(data.columns.color).toEqual(c.json.data.columns.color);
      expect(data.columns.label).toEqual(c.json.data.columns.label);
    }
    // A payload without a buffer reaches the plot as it came.
    binding.renderValue(c.json);
    expect(seen[2]).toBe(c.json.data);
  });
});
