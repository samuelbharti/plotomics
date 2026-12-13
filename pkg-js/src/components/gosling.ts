/**
 * Gosling: declarative genomics figures.
 *
 * This component wraps Gosling.js (a grammar of scalable, linked, interactive
 * nucleotide graphics) and takes all its input from a config. The other
 * components read a columnar `PlotomicsData`, but Gosling reads only its spec:
 * `options.spec` is a Gosling JSON specification, and *the data comes in
 * through the spec's own `data` blocks* (tileset URLs, indexed
 * BAM/BED/VCF/BigWig, CSV/JSON URLs or inline values). The factory does not use
 * its `data` argument.
 *
 * Gosling brings in HiGlass, PixiJS and React, and streams and tiles large
 * genomic datasets on the GPU, so this component adds no SVG overlay of its
 * own. It renders Gosling's own React component into a React root that it owns.
 * A new spec re-renders that root, and Gosling updates in place. A new padding
 * or theme mounts a new Gosling component, since Gosling keeps its view for
 * those. destroy() unmounts the root, and only the unmount lets HiGlass free
 * its WebGL context and its window listeners. Gosling's `embed()` mounts a root
 * it never unmounts, so each update leaked one.
 *
 * The pure helpers for options and specs live in `./gosling-spec.ts`, so the
 * tests can run them without importing `gosling.js`, which is browser-only.
 */
import type {
  PlotomicsData,
  PlotomicsFactory,
  PlotomicsInstance,
} from "../core/index.js";
import { canvasToPNG, themePadding } from "../core/index.js";
import { guardDestroy } from "../core/dom.js";
import { GoslingComponent } from "gosling.js";
import { createElement, createRef } from "react";
import { type Root, createRoot } from "react-dom/client";
import {
  type GoslingOptions,
  defaultGoslingOptions,
  embedOptions,
  goslingPadding,
  isValidSpec,
  mergeGoslingOptions,
} from "./gosling-spec.js";

export {
  type GoslingOptions,
  defaultGoslingOptions,
  embedOptions,
  isValidSpec,
  mergeGoslingOptions,
} from "./gosling-spec.js";

/** The API Gosling's component exposes through its ref. Kept structural so we
 * don't have to import Gosling's internal `GoslingApi`/`HiGlassApi` types. */
export interface GoslingApiLike {
  getCanvas(options?: {
    resolution?: number;
    transparentBackground?: boolean;
  }): { canvas: HTMLCanvasElement };
  exportPng?(transparentBackground?: boolean): void;
  exportPdf?(transparentBackground?: boolean): void;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export const createGosling: PlotomicsFactory<GoslingOptions> = (
  el,
  initial,
) => {
  let opts: GoslingOptions = mergeGoslingOptions(
    defaultGoslingOptions,
    initial.options,
  );

  el.style.position = el.style.position || "relative";
  const host = document.createElement("div");
  // The host keeps the padding of the default theme inside its own box,
  // around the space Gosling pads with its own `padding` option.
  const pad = themePadding({});
  host.style.cssText =
    "position:relative;box-sizing:border-box;width:100%;height:100%;" +
    `padding:${pad.top}px ${pad.right}px ${pad.bottom}px ${pad.left}px;`;
  el.appendChild(host);

  let root: Root | null = null;
  let destroyed = false;
  // Gosling's component hands its API out through this ref once mounted.
  const ref = createRef<{ api: GoslingApiLike }>();

  /** Render the current spec into the root, or clear it for no valid spec. */
  function render() {
    if (destroyed) return;
    const spec = opts.spec;
    if (!isValidSpec(spec)) {
      root?.unmount();
      root = null;
      return;
    }
    if (!root) root = createRoot(host);
    root.render(
      createElement(GoslingComponent, {
        // Gosling keeps its view when only the padding changes, and skips a
        // new theme for a spec with ids, so either change mounts a new
        // component (which frees the old one's WebGL context).
        key: JSON.stringify([opts.padding ?? null, opts.theme ?? null]),
        ref,
        spec,
        // A reactive component applies a new spec 300 ms later on a timer,
        // which throws if the view is unmounted first. Without it the new
        // spec applies at once, as each embed() call did.
        reactive: false,
        // The host already pads by the theme default, so Gosling, unless
        // told otherwise, pads by the rest of its own 60 px.
        ...embedOptions({
          ...opts,
          padding: goslingPadding(opts.padding, pad.top),
        }),
      }),
    );
  }

  render();

  const instance: PlotomicsInstance<GoslingOptions> = {
    // Gosling is spec-driven; columnar data is not used. The host adapters
    // always call it, so it stays as a no-op.
    setData(_next: PlotomicsData) {
      /* no-op: data flows through options.spec */
    },
    setOptions(next) {
      const prev = opts;
      opts = mergeGoslingOptions(opts, next);
      if (
        opts.spec !== prev.spec ||
        opts.padding !== prev.padding ||
        opts.theme !== prev.theme
      ) {
        render();
      }
    },
    resize(_w, _h) {
      // Gosling/HiGlass track their size from the container via a
      // ResizeObserver, and `host` fills `el`, so there is nothing to push
      // down.
    },
    async exportPNG(scale = 2) {
      if (destroyed || !root) return null;
      const api = ref.current?.api;
      if (!api) return null;
      try {
        const { canvas } = api.getCanvas({ resolution: scale });
        return canvasToPNG(canvas, 1);
      } catch {
        return null;
      }
    },
    destroy() {
      destroyed = true;
      // Unmounting runs HiGlass's own teardown, which frees its WebGL context
      // and its window and document listeners.
      root?.unmount();
      root = null;
      host.remove();
    },
  };

  return guardDestroy(instance);
};
