import Graph from "graphology";
import Sigma from "sigma";
import { afterEach, describe, expect, it } from "vitest";
import { createNetwork } from "../../src/components/network.js";
import { OUTLINE_MAX, createVolcano } from "../../src/components/volcano.js";
import { FADED_OPACITY, type PlotomicsInstance } from "../../src/core/index.js";

// The volcano and the network at omics scale: 200k genes with 50 labels,
// and 5000 nodes with 20,000 edges in 12 groups. The labels keep clear of
// each other through a zoom, the class legend fades the other classes, new
// padding sends no point to the GPU again, the network hover processes no
// node again, and the exports hold the plots.

const N_GENES = 200_000;
const N_NODES = 5000;
const N_EDGES = 20_000;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
const poll = { timeout: 30_000, interval: 20 };

let instances: PlotomicsInstance<unknown>[] = [];
afterEach(() => {
  for (const i of instances) i.destroy();
  instances = [];
  document.body.replaceChildren();
});

function box(width = 900, height = 600) {
  const el = document.createElement("div");
  el.style.cssText = `width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

/** A seeded uniform generator. */
function uniform(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** 200k genes, many of them crowded near the top, as a large study gives. */
function genes() {
  const u = uniform(11);
  const x = new Float32Array(N_GENES);
  const y = new Float32Array(N_GENES);
  const label: string[] = new Array(N_GENES);
  for (let i = 0; i < N_GENES; i += 1) {
    const n =
      Math.sqrt(-2 * Math.log(Math.max(u(), 1e-12))) *
      Math.cos(2 * Math.PI * u());
    x[i] = n * 1.5;
    y[i] = Math.abs(n * 1.5) * (2 + 6 * u()) + u() * 2;
    label[i] = `GENE${i}`;
  }
  return { columns: { x, y, label } };
}

/** The gene labels drawn, and their boxes. */
function labelBoxes(el: HTMLElement) {
  return Array.from(el.querySelectorAll("svg text"))
    .filter((t) => /^GENE\d+$/.test(t.textContent ?? ""))
    .map((t) => t.getBoundingClientRect());
}

/** Whether no two boxes overlap by more than a pixel. */
function noOverlap(boxes: DOMRect[]) {
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i] as DOMRect;
      const b = boxes[j] as DOMRect;
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 1 && h > 1) return false;
    }
  }
  return true;
}

/** Count the textures sent to the GPU with at least 10,000 texels. */
function countUploads() {
  let count = 0;
  const protos = [
    WebGLRenderingContext.prototype,
    WebGL2RenderingContext.prototype,
  ] as unknown as Record<string, (...a: unknown[]) => unknown>[];
  const real = protos.map((p) => p.texImage2D);
  protos.forEach((p, k) => {
    p.texImage2D = function (this: unknown, ...args: unknown[]) {
      if (args.length > 8 && (args[3] as number) * (args[4] as number) >= 1e4) {
        count += 1;
      }
      return (real[k] as (...a: unknown[]) => unknown).apply(this, args);
    };
  });
  return {
    get count() {
      return count;
    },
    restore() {
      protos.forEach((p, k) => {
        p.texImage2D = real[k] as (...a: unknown[]) => unknown;
      });
    },
  };
}

describe("volcano at 200k genes with 50 labels", () => {
  it("keeps the labels clear of each other through a zoom, fades from its legend, and moves for new padding", async () => {
    expect(OUTLINE_MAX).toBeLessThan(N_GENES);
    const uploads = countUploads();
    try {
      const el = box();
      const v = createVolcano(el, {
        data: genes(),
        options: {
          labelTopN: 50,
          legendPosition: "right",
          colors: { up: "#cc0000", down: "#0000cc", ns: "#909090" },
        },
      });
      instances.push(v);
      await expect.poll(() => labelBoxes(el).length, poll).toBeGreaterThan(10);
      await wait(300);
      const canvas = el.querySelector("canvas") as HTMLCanvasElement;
      const plot = canvas.getBoundingClientRect();
      const first = labelBoxes(el);
      expect(noOverlap(first)).toBe(true);
      for (const b of first) {
        expect(b.left).toBeGreaterThanOrEqual(plot.left - 1);
        expect(b.right).toBeLessThanOrEqual(plot.right + 1);
      }

      // A zoom at the first label places the labels again, clear of each other.
      const lb = first[0] as DOMRect;
      for (let i = 0; i < 6; i += 1) {
        canvas.dispatchEvent(
          new WheelEvent("wheel", {
            deltaY: -100,
            clientX: lb.left + lb.width / 2,
            clientY: lb.top + lb.height / 2,
            bubbles: true,
            cancelable: true,
          }),
        );
        await frame();
      }
      await wait(400);
      expect(noOverlap(labelBoxes(el))).toBe(true);

      // The legend fades the other classes and their labels.
      const up = el.querySelector('[data-legend-key="up"]') as SVGGElement;
      up.dispatchEvent(new MouseEvent("mouseenter"));
      const down = el.querySelector('[data-legend-key="down"]') as SVGGElement;
      expect(down.getAttribute("opacity")).toBe(String(FADED_OPACITY));
      up.dispatchEvent(new MouseEvent("mouseleave"));

      // New padding moves the plot area and sends no point again.
      const before = uploads.count;
      v.setOptions({ theme: { padding: 30 } });
      await expect
        .poll(() => canvas.getBoundingClientRect().top, poll)
        .not.toBe(plot.top);
      await wait(200);
      expect(uploads.count).toBe(before);

      expect(v.exportSVG()).toContain("not significant");
      const png = await v.exportPNG?.(1);
      expect((png as Blob).size).toBeGreaterThan(10_000);
    } finally {
      uploads.restore();
    }
  });
});

/** 5000 nodes on a grid in 12 groups, and 20,000 edges between near nodes. */
function graph() {
  const u = uniform(23);
  const side = Math.ceil(Math.sqrt(N_NODES));
  const id = Array.from({ length: N_NODES }, (_, i) => `N${i}`);
  const source: string[] = [];
  const target: string[] = [];
  for (let e = 0; e < N_EDGES; e += 1) {
    const a = Math.floor(u() * N_NODES);
    let b = Math.min(
      N_NODES - 1,
      Math.max(0, a + Math.floor((u() - 0.5) * 4 * side)),
    );
    if (b === a) b = (a + 1) % N_NODES;
    source.push(id[a] as string);
    target.push(id[b] as string);
  }
  return {
    columns: {
      id,
      x: id.map((_, i) => i % side),
      y: id.map((_, i) => Math.floor(i / side)),
      size: id.map(() => 4),
      source,
      target,
    },
    meta: { nodeGroup: id.map((_, i) => `module ${(i % 12) + 1}`) },
  };
}

describe("network at 5000 nodes and 20,000 edges", () => {
  it("fades on a hover and from its legend without processing the graph, and moves for new padding", async () => {
    const warn = console.warn;
    console.warn = () => {};
    const sigma = Sigma.prototype as unknown as {
      refresh: (...a: unknown[]) => unknown;
    };
    const refresh = sigma.refresh;
    const graphProto = Graph.prototype as unknown as {
      addNode: (...a: unknown[]) => unknown;
    };
    const addNode = graphProto.addNode;
    try {
      const el = box();
      const net = createNetwork(el, { data: graph() });
      instances.push(net);
      await wait(300);
      const nodes = el.querySelector("canvas.sigma-nodes") as HTMLCanvasElement;
      let refreshes = 0;
      sigma.refresh = function (this: unknown, ...a: unknown[]) {
        refreshes += 1;
        return refresh.apply(this, a);
      };

      // Move over the graph until a node is hovered.
      const mouse = el.querySelector("canvas.sigma-mouse") as HTMLCanvasElement;
      const r = mouse.getBoundingClientRect();
      let hovered = false;
      for (let i = 0; i < 400 && !hovered; i += 1) {
        mouse.dispatchEvent(
          new MouseEvent("mousemove", {
            clientX: r.left + 20 + (i % 40) * ((r.width - 40) / 40),
            clientY: r.top + 20 + Math.floor(i / 40) * ((r.height - 40) / 10),
            bubbles: true,
          }),
        );
        hovered = nodes.style.opacity === String(FADED_OPACITY);
      }
      expect(hovered).toBe(true);
      expect(refreshes).toBe(0);
      mouse.dispatchEvent(
        new MouseEvent("mousemove", {
          clientX: r.left + 1,
          clientY: r.top + 1,
          bubbles: true,
        }),
      );

      // The legend fades the other groups.
      const entry = el.querySelector(
        '[data-legend-key="module 1"]',
      ) as SVGGElement;
      entry.dispatchEvent(new MouseEvent("mouseenter"));
      expect(nodes.style.opacity).toBe(String(FADED_OPACITY));
      expect(refreshes).toBe(0);
      entry.dispatchEvent(new MouseEvent("mouseleave"));
      sigma.refresh = refresh;

      // New padding builds no graph again.
      let added = 0;
      graphProto.addNode = function (this: unknown, ...a: unknown[]) {
        added += 1;
        return addNode.apply(this, a);
      };
      const top = nodes.getBoundingClientRect().top;
      net.setOptions({ theme: { padding: 30 } });
      expect(nodes.getBoundingClientRect().top).not.toBe(top);
      expect(added).toBe(0);
      graphProto.addNode = addNode;

      expect(net.exportSVG?.() ?? "").toContain(">module 1</text>");
      const png = await net.exportPNG?.(1);
      expect((png as Blob).size).toBeGreaterThan(10_000);
    } finally {
      sigma.refresh = refresh;
      graphProto.addNode = addNode;
      console.warn = warn;
    }
  });
});
