/**
 * Genome viewer: an IGV browser embedded through igv.js.
 *
 * The columnar components (volcano, heatmap, ...) read data columns. This one
 * is *config-driven*: igv.js streams and tiles remote indexed files (BAM/CRAM,
 * bigWig, VCF, BED, ...) by itself, so there is no binary transport here. All
 * the data comes in through the browser config, as URLs.
 *
 * igv.createBrowser is asynchronous (it returns a Promise<Browser>), but the
 * plotomics factory returns a PlotomicsInstance *synchronously*. The browser
 * starts at once. Option changes that arrive before it is ready only update the
 * stored options, and once it is live the stored options apply in full (locus
 * and tracks). A change to `genome` or `config` builds a new browser. destroy()
 * removes the browser and clears the element, also when it races a browser that
 * is still pending. A browser that igv.js cannot start leaves a message in its
 * place, with the reason igv.js gave, and a browser with no genome shows
 * "No genome loaded".
 *
 * The view takes the look of the default theme: track names without boxes in
 * the muted text colour and font, the ruler, the ideogram and the data axes in
 * quiet greys, features that have no colour of their own in the first theme
 * colour, and the theme background. A reference with no cytoband file shows
 * no ideogram, unless the config sets `showIdeogram`. The SVG and PNG exports
 * show the same look. See igv-look.ts.
 *
 * igv.js draws no canvas a PNG could copy, so exportPNG draws the SVG view
 * igv.js gives onto a canvas, with the padding around it.
 */
import {
  type PlotPadding,
  type PlotomicsData,
  type PlotomicsFactory,
  type PlotomicsInstance,
  clearElement,
  compositePNG,
  defaultTheme,
  padSVG,
  serializeSVG,
  themePadding,
} from "../core/index.js";
import { withTitles } from "../core/titles.js";
import { guardDestroy } from "../core/dom.js";
import {
  type IgvBrowserLike,
  dressBrowser,
  igvLook,
  igvStyleSheet,
  withLookDefaults,
} from "./igv-look.js";
// Import the runtime value from the ESM build explicitly: the package's `main`
// field points at a UMD bundle (`module.exports = factory()`) with no `default`
// export, which esbuild cannot import as `default`. The `module`/ESM build does
// expose a proper default export. Types still come from the package root.
import igv from "igv/dist/igv.esm.js";
import type { Browser, CreateOpt } from "igv";
import {
  type IgvOptions,
  assembleConfig,
  copyForIgv,
  defaultIgvOptions,
  mergeOptions,
  stableJSON,
  trackKey,
} from "./igv-config.js";

// Re-export the pure config surface so consumers import from one place while
// the helpers stay unit-testable without loading the igv bundle (which touches
// `document` at import time and cannot run headless). See igv-config.ts.
export {
  type IgvOptions,
  assembleConfig,
  defaultIgvOptions,
  trackKey,
} from "./igv-config.js";

/**
 * An SVG of igv.js with `pad` around it, on the default theme background.
 * Text that is not an SVG of a known size comes back as it is.
 */
function padIgvSVG(svgText: string, pad: PlotPadding): string {
  const doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
  const svg = doc.documentElement;
  const width = Number.parseFloat(svg.getAttribute("width") ?? "");
  const height = Number.parseFloat(svg.getAttribute("height") ?? "");
  // A view box other than the plain one of its size would need scaling.
  const box = (svg.getAttribute("viewBox") ?? `0 0 ${width} ${height}`)
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (
    svg.localName !== "svg" ||
    !(width > 0) ||
    !(height > 0) ||
    doc.querySelector("parsererror") ||
    box.join(" ") !== `0 0 ${width} ${height}`
  ) {
    return svgText;
  }
  return serializeSVG(
    padSVG(
      svg as unknown as SVGSVGElement,
      width,
      height,
      pad,
      defaultTheme.background,
    ),
  );
}

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * The SVG of igv.js as an element `width` x `height` px, for a PNG. It is
 * nested in an <svg> of its size, so a view box of its own keeps its
 * scale. Null for text that is not an SVG of a known size.
 */
function igvSVGElement(
  svgText: string,
): { svg: SVGSVGElement; width: number; height: number } | null {
  const doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
  const inner = doc.documentElement;
  const width = Number.parseFloat(inner.getAttribute("width") ?? "");
  const height = Number.parseFloat(inner.getAttribute("height") ?? "");
  if (
    inner.localName !== "svg" ||
    !(width > 0) ||
    !(height > 0) ||
    doc.querySelector("parsererror")
  ) {
    return null;
  }
  const svg = document.createElementNS(SVG_NS, "svg") as SVGSVGElement;
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.appendChild(document.importNode(inner, true));
  return { svg, width, height };
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

const createUntitled: PlotomicsFactory<IgvOptions> = (el, initial) => {
  let opts: IgvOptions = mergeOptions(defaultIgvOptions, initial.options);

  el.style.position = el.style.position || "relative";
  const host = document.createElement("div");
  // igv.js draws to the edges of its container, so the host keeps the
  // padding of the default theme inside its own box, or the padding of a
  // `theme` in the options, as the title, subtitle and caption make room.
  const paddingOf = (o: IgvOptions) => {
    const theme = (o as { theme?: unknown }).theme;
    return themePadding(
      theme && typeof theme === "object"
        ? (theme as { padding?: PlotPadding })
        : {},
    );
  };
  let pad = paddingOf(opts);
  const placeHost = () => {
    host.style.cssText =
      "box-sizing:border-box;width:100%;height:100%;" +
      `padding:${pad.top}px ${pad.right}px ${pad.bottom}px ${pad.left}px;` +
      `background:${defaultTheme.background};`;
  };
  placeHost();
  el.appendChild(host);

  // The default theme for the view igv.js draws: a style sheet for the
  // shadow root it draws in, and wrappers on the tracks of each browser.
  const look = igvLook(defaultTheme);
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(igvStyleSheet(look));

  // A note in place of the view: why igv.js could not start, or that no
  // genome is loaded. It sits next to the host, since igv.js draws in a
  // shadow root on the host, and a shadow root shows none of the host's
  // own children.
  let note: HTMLDivElement | null = null;

  let browser: Browser | null = null;
  // True once destroy() has run: prevents a late-resolving createBrowser from
  // attaching a browser we then leak.
  let destroyed = false;
  // Each new browser gets a number; a browser that resolves after a newer one
  // was asked for is removed at once.
  let generation = 0;
  // The locus and the tracks the live browser shows. Tracks are compared by
  // their content, because anywidget hands over freshly decoded objects on
  // every change. igv.js gets copies of the configs, since it writes into
  // them, and the stored options stay as they came.
  let currentLocus: string | null = null;
  let loadedTracks = new Set<string>();
  // The relayout igv.js runs after resize() goes on after the call returns.
  // A browser is removed only once it is done: removed first, igv.js threw
  // from the relayout, as it read the tracks it had let go.
  let relayout: Promise<unknown> = Promise.resolve();

  /** Remove `b` once a relayout in progress is done. */
  function removeLater(b: Browser) {
    void relayout.then(() => igv.removeBrowser(b));
  }

  function startBrowser() {
    const gen = ++generation;
    clearNote();
    const config = withLookDefaults(assembleConfig(opts));
    currentLocus = (config.locus as string | undefined) ?? null;
    loadedTracks = new Set(
      ((config.tracks as Record<string, unknown>[] | undefined) ?? []).map(
        trackKey,
      ),
    );
    igv
      .createBrowser(host, copyForIgv(config) as unknown as CreateOpt)
      .then((b) => {
        if (destroyed || gen !== generation) {
          // destroy() ran, or a newer browser was asked for, while this one
          // loaded: tear it down at once.
          igv.removeBrowser(b);
          return;
        }
        browser = b;
        dress(b);
        if (!hasGenome(b)) showNote("No genome loaded", "status");
        // Options that changed while the browser loaded apply now.
        syncBrowser();
      })
      .catch((err) => {
        // Surface the failure without breaking the host page.
        console.error("plotomics igv: failed to create browser", err);
        if (destroyed || gen !== generation) return;
        showFailure(err);
      });
  }

  /** Dress a live browser in the default theme and draw it again. */
  function dress(b: Browser) {
    const shadow = host.shadowRoot;
    if (shadow && !shadow.adoptedStyleSheets.includes(sheet)) {
      shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, sheet];
    }
    dressBrowser(b as unknown as IgvBrowserLike, look);
    (b as unknown as { repaintViews?: () => void }).repaintViews?.();
  }

  /** Whether igv.js loaded a genome or a reference into `b`. */
  function hasGenome(b: Browser): boolean {
    return (b as unknown as { genome?: unknown }).genome != null;
  }

  /** Show `text` in place of the view, which hides until the note goes. */
  function showNote(text: string, role: "alert" | "status") {
    clearNote();
    // Not `visibility`: the igv.js container resets it, and its spinner
    // would keep turning over the note.
    host.style.display = "none";
    const n = document.createElement("div");
    n.setAttribute("role", role);
    n.style.cssText =
      "position:absolute;inset:0;display:flex;align-items:center;" +
      "justify-content:center;box-sizing:border-box;padding:12px;" +
      `text-align:center;background:${defaultTheme.background};` +
      `color:${defaultTheme.muted};font-family:${defaultTheme.fontFamily};` +
      `font-size:${look.labelSize}px;`;
    n.textContent = text;
    el.appendChild(n);
    note = n;
  }

  function clearNote() {
    note?.remove();
    note = null;
    host.style.display = "";
  }

  /**
   * Put a message where the browser would be: igv.js leaves its spinner
   * turning when it cannot start.
   */
  function showFailure(err: unknown) {
    clearElement(host);
    const reason =
      err instanceof Error ? err.message : err == null ? "" : String(err);
    showNote(
      reason ? `IGV could not start: ${reason}` : "IGV could not start.",
      "alert",
    );
  }

  /** Bring the live browser to the stored locus and tracks. */
  function syncBrowser() {
    if (!browser) return;
    if (opts.locus && opts.locus !== currentLocus) {
      currentLocus = opts.locus;
      browser.search(opts.locus);
    }
    // `tracks` is additive: entries the browser does not show yet are loaded.
    if (Array.isArray(opts.tracks)) {
      for (const track of opts.tracks) {
        const key = trackKey(track);
        if (loadedTracks.has(key)) continue;
        loadedTracks.add(key);
        void browser.loadTrack(copyForIgv(track) as never).catch((err) => {
          console.error("plotomics igv: failed to load track", err);
        });
      }
    }
  }

  function applyOptions(next: Partial<IgvOptions>) {
    const prev = opts;
    opts = mergeOptions(opts, next);
    const nextPad = paddingOf(opts);
    if (JSON.stringify(nextPad) !== JSON.stringify(pad)) {
      pad = nextPad;
      placeHost();
      instance.resize(0, 0);
    }
    // The genome or a full config cannot change in place: build a new
    // browser for it.
    const rebuild =
      opts.genome !== prev.genome ||
      stableJSON(opts.config ?? null) !== stableJSON(prev.config ?? null);
    if (rebuild) {
      if (browser) {
        removeLater(browser);
        browser = null;
      }
      clearElement(host);
      startBrowser();
      return;
    }
    // Not ready yet: the stored options apply when the browser is live.
    syncBrowser();
  }

  startBrowser();

  const instance: PlotomicsInstance<IgvOptions> = {
    // Columnar data is unused: igv.js streams via config URLs.
    setData(_next: PlotomicsData) {
      /* no-op; data flows through options.config (URLs). */
    },
    setOptions(next) {
      applyOptions(next);
    },
    resize() {
      // igv.js tracks its container size internally and re-lays out on window
      // resize; a relayout of this browser covers tab/accordion reveals, as
      // igv.visibilityChange() does for every browser on the page. If the
      // browser isn't ready there is nothing to nudge.
      if (!browser) return;
      const live = browser as unknown as { layoutChange?: () => unknown };
      const done = live.layoutChange
        ? live.layoutChange.call(browser)
        : igv.visibilityChange();
      relayout = Promise.resolve(done).catch(() => undefined);
    },
    exportSVG() {
      // igv.js can serialize the current view to SVG once the browser is
      // live. It draws it at the size of its own view, so the padding the
      // host keeps goes around it, as in the other plots' exports. A
      // browser with no genome has no view to export. Viewports igv.js made
      // since the last export get the themed track names first.
      if (!browser || !hasGenome(browser)) return null;
      dressBrowser(browser as unknown as IgvBrowserLike, look);
      return padIgvSVG(browser.toSVG(), pad);
    },
    async exportPNG(scale = 2) {
      // The SVG view of igv.js drawn onto a canvas, with the padding the
      // host keeps around it, as in the other plots' PNGs. Null until the
      // browser is live, and while it has no genome.
      if (!browser || !hasGenome(browser)) return null;
      dressBrowser(browser as unknown as IgvBrowserLike, look);
      const view = igvSVGElement(browser.toSVG());
      if (!view) return null;
      return compositePNG({
        width: view.width,
        height: view.height,
        scale,
        padding: pad,
        background: defaultTheme.background,
        element: el,
        layers: [],
        overlay: view.svg,
      });
    },
    destroy() {
      destroyed = true;
      if (browser) {
        removeLater(browser);
        browser = null;
      }
      // If a browser is still loading, its resolution handler sees
      // `destroyed` and removes it.
      clearElement(el);
      note = null;
    },
  };

  return guardDestroy(instance);
};

// The plot, with the title, the subtitle and the caption of
// TitleOptions drawn around it.
export const createIgv = withTitles(createUntitled);
