import { afterEach, describe, expect, it, vi } from "vitest";
import { createEmbedding } from "../../src/components/embedding.js";
import { createSpatial } from "../../src/components/spatial.js";
import { FADED_OPACITY, type PlotomicsInstance } from "../../src/core/index.js";
import { groupCentres } from "../../src/core/legend-data.js";

// The embedding and the spatial map at omics scale, with the names of the
// groups on the plot: 500k cells in 40 clusters, and 5000 spots in 12
// domains over a tissue image. The times go to the console; no test fails
// on a time.

// Count the centre computations; the real one still runs.
vi.mock("../../src/core/legend-data.js", { spy: true });

const N_CELLS = 500_000;
const N_SPOTS = 5000;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const poll = { timeout: 30_000, interval: 20 };

let instances: PlotomicsInstance<unknown>[] = [];
afterEach(() => {
  for (const i of instances) i.destroy();
  instances = [];
  document.body.replaceChildren();
});

function box(width: number, height: number) {
  const el = document.createElement("div");
  el.style.cssText = `position:absolute;left:0;top:0;width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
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

/** Cells in 40 clusters on a grid of 8 columns and 5 rows. */
function cells() {
  const g = normals(7);
  const x = new Float32Array(N_CELLS);
  const y = new Float32Array(N_CELLS);
  const color: string[] = new Array(N_CELLS);
  for (let i = 0; i < N_CELLS; i += 1) {
    const c = i % 40;
    x[i] = (c % 8) * 10 + g();
    y[i] = (4 - Math.floor(c / 8)) * 10 + g();
    color[i] = `cluster ${c + 1}`;
  }
  return { columns: { x, y, color } };
}

const names = (el: HTMLElement) =>
  Array.from(el.querySelectorAll("[data-label-key]")) as SVGTextElement[];

/** Whether any two of the boxes overlap. */
function overlapping(nodes: Element[]): boolean {
  const boxes = nodes.map((n) => n.getBoundingClientRect());
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i] as DOMRect;
      const b = boxes[j] as DOMRect;
      if (a.left < b.right && b.left < a.right && a.top < b.bottom) {
        if (b.top < a.bottom) return true;
      }
    }
  }
  return false;
}

/**
 * Count the uploads of textures with `floor` texels or more: the points
 * go to the graphics card in one.
 */
function countUploads(floor: number) {
  let n = 0;
  const undo: (() => void)[] = [];
  for (const ctx of [WebGLRenderingContext, WebGL2RenderingContext]) {
    const proto = ctx.prototype as unknown as {
      texImage2D: (...a: unknown[]) => void;
    };
    const was = proto.texImage2D;
    proto.texImage2D = function (this: unknown, ...a: unknown[]) {
      const w = a[3];
      const h = a[4];
      if (typeof w === "number" && typeof h === "number" && w * h >= floor) {
        n += 1;
      }
      return was.apply(this, a);
    };
    undo.push(() => {
      proto.texImage2D = was;
    });
  }
  return {
    count: () => n,
    stop: () => {
      for (const u of undo) u();
    },
  };
}

describe("points at scale", () => {
  it("names 40 clusters of 500k cells, moves the names with a zoom and fades clusters without an upload", async () => {
    const data = cells();
    const centres = vi.mocked(groupCentres);
    centres.mockClear();
    const el = box(900, 600);
    const t0 = performance.now();
    const emb = createEmbedding(el, {
      data,
      options: { legendPosition: "data" },
    });
    instances.push(emb);
    await expect.poll(() => names(el).length, poll).toBe(40);
    const shown = performance.now() - t0;
    expect(overlapping(names(el))).toBe(false);
    const tc = performance.now();
    const codes = new Int32Array(N_CELLS);
    for (let i = 0; i < N_CELLS; i += 1) codes[i] = i % 40;
    groupCentres(data.columns.x, data.columns.y, codes, 40);
    const centreMs = performance.now() - tc;
    centres.mockClear();

    // A zoom moves the names and works out no centre.
    const before = names(el).map((t) => t.getAttribute("x"));
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const r = canvas.getBoundingClientRect();
    const tz = performance.now();
    canvas.dispatchEvent(
      new WheelEvent("wheel", {
        deltaY: -200,
        clientX: r.left + r.width / 2,
        clientY: r.top + r.height / 2,
        bubbles: true,
        cancelable: true,
      }),
    );
    await expect
      .poll(() => names(el).map((t) => t.getAttribute("x")), poll)
      .not.toEqual(before);
    const zoomMs = performance.now() - tz;
    expect(overlapping(names(el))).toBe(false);
    expect(centres).not.toHaveBeenCalled();

    // The legend beside the plot: a hover on an entry fades the other
    // clusters with no upload of the points.
    emb.setOptions({ legendPosition: "right" });
    const entry = () => el.querySelector('[data-legend-key="cluster 3"]');
    await expect.poll(entry, poll).not.toBeNull();
    await wait(300);
    const uploads = countUploads(N_CELLS);
    let hoverMs = 0;
    try {
      const th = performance.now();
      entry()?.dispatchEvent(new MouseEvent("mouseenter"));
      hoverMs = performance.now() - th;
      const others = Array.from(
        el.querySelectorAll("[data-legend-key]"),
      ).filter((g) => g.getAttribute("opacity") === String(FADED_OPACITY));
      expect(others).toHaveLength(19);
      await wait(200);
      entry()?.dispatchEvent(new MouseEvent("mouseleave"));
      await wait(200);
      expect(uploads.count()).toBe(0);
    } finally {
      uploads.stop();
    }
    console.log(
      `embedding 500k: names shown ${shown.toFixed(0)} ms, centres ${centreMs.toFixed(1)} ms, zoom to moved names ${zoomMs.toFixed(0)} ms, legend hover ${hoverMs.toFixed(1)} ms`,
    );
  });

  it("names 12 domains of 5000 spots on a tissue image, and fades the others on a hover", async () => {
    const img = document.createElement("canvas");
    img.width = 1200;
    img.height = 1000;
    const ctx = img.getContext("2d") as CanvasRenderingContext2D;
    const grad = ctx.createRadialGradient(600, 500, 50, 600, 500, 600);
    grad.addColorStop(0, "#f3c6d8");
    grad.addColorStop(1, "#7a3e6b");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1200, 1000);
    const url = img.toDataURL("image/jpeg", 0.8);
    const x: number[] = [];
    const y: number[] = [];
    const color: string[] = [];
    for (let i = 0; i < N_SPOTS; i += 1) {
      const cx = (i % 80) * 14 + 40 + (Math.floor(i / 80) % 2) * 7;
      const cy = Math.floor(i / 80) * 12 + 60;
      x.push(cx);
      y.push(cy);
      const band = Math.floor((cx / 1200) * 4) + 4 * Math.floor((cy / 820) * 3);
      color.push(`domain ${band + 1}`);
    }
    const el = box(900, 700);
    const t0 = performance.now();
    const sp = createSpatial(el, {
      data: {
        columns: { x, y, color },
        meta: { image: url, imgWidth: 1200, imgHeight: 1000 },
      },
      options: { legendPosition: "data" },
    });
    instances.push(sp);
    const first = performance.now() - t0;
    expect(names(el)).toHaveLength(12);
    expect(overlapping(names(el))).toBe(false);
    // The image loads, and the names stay over it.
    await wait(300);
    expect(names(el)).toHaveLength(12);

    // A spot of domain 1, the first one, fades the names of the others.
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const r = canvas.getBoundingClientRect();
    const k = Math.min(r.width / 1200, r.height / 1000);
    const left = r.left + (r.width - 1200 * k) / 2;
    const top = r.top + (r.height - 1000 * k) / 2;
    const th = performance.now();
    canvas.dispatchEvent(
      new MouseEvent("mousemove", {
        clientX: left + 40 * k,
        clientY: top + 60 * k,
        bubbles: true,
      }),
    );
    const hoverMs = performance.now() - th;
    const faded = names(el).filter(
      (t) => t.getAttribute("opacity") === String(FADED_OPACITY),
    );
    expect(faded).toHaveLength(11);
    console.log(
      `spatial 5000 spots: first draw ${first.toFixed(1)} ms, spot hover with the fade ${hoverMs.toFixed(1)} ms`,
    );
  });
});
