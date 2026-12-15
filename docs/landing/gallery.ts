/**
 * The browser side of scripts/landing-thumbnails.mjs. It mounts one
 * component at a time with the demo data, waits for it to draw, takes the
 * component's own export, and encodes it as WebP for docs/gallery/. The
 * data comes from docs/data, which the script serves at data/, and the
 * genome viewer loads hg38 and an ENCODE track over the network. It is not
 * part of the landing page bundle.
 */
import {
  aml1Fishplot,
  airwayClustermap,
  airwayTreemap,
  airwayVolcano,
  brainSpots,
  brcaRainfall,
  contactMap,
  detectedGenes,
  gwasManhattan,
  igvMyc,
  lamlCnHeatmap,
  lamlCopyNumber,
  lamlGistic,
  lamlKaryotype,
  lamlLollipop,
  lamlOncoplot,
  lamlSpectra,
  lamlSurvival,
  loadAirway,
  loadBrcaSnv,
  loadClones,
  loadGwas,
  loadHic,
  loadLaml,
  loadLamlCn,
  loadLamlGistic,
  loadLamlVariants,
  loadPbmc,
  loadSbs,
  loadString,
  loadVisium,
  markerCorrelation,
  markerDots,
  markerViolins,
  pbmcCells,
  stringNetwork,
  typeMeans,
} from "../../pkg-js/dev/real-data.js";
import { createClustermap } from "../../pkg-js/src/components/clustermap.js";
import { createDotplot } from "../../pkg-js/src/components/dotplot.js";
import { createEmbedding } from "../../pkg-js/src/components/embedding.js";
import { createFishplot } from "../../pkg-js/src/components/fishplot.js";
import { createGenome } from "../../pkg-js/src/components/genome.js";
import { createHeatmap } from "../../pkg-js/src/components/heatmap.js";
import { createHic } from "../../pkg-js/src/components/hic.js";
import { createIgv } from "../../pkg-js/src/components/igv.js";
import { createKaryotype } from "../../pkg-js/src/components/karyotype.js";
import { createKm } from "../../pkg-js/src/components/km.js";
import { createLollipop } from "../../pkg-js/src/components/lollipop.js";
import { createNetwork } from "../../pkg-js/src/components/network.js";
import { createOncoplot } from "../../pkg-js/src/components/oncoplot.js";
import { createProfile } from "../../pkg-js/src/components/profile.js";
import { createSpatial } from "../../pkg-js/src/components/spatial.js";
import { createTrack } from "../../pkg-js/src/components/track.js";
import { createTreemap } from "../../pkg-js/src/components/treemap.js";
import { createUpset } from "../../pkg-js/src/components/upset.js";
import { createViolin } from "../../pkg-js/src/components/violin.js";
import { createVolcano } from "../../pkg-js/src/components/volcano.js";
import type { PlotomicsInstance } from "../../pkg-js/src/core/index.js";
import { createStack } from "../../pkg-js/src/core/stack.js";

type Plot = PlotomicsInstance<unknown>;

/**
 * One maker per component, named as the files in docs/gallery/. Where a
 * full plot is too dense for a 400 x 300 card, the maker draws less of it:
 * fewer labels or genes, the strongest genes of the treemap, no risk table
 * under the survival curves, the lollipop labels beside their heads, and
 * no legend beside the clone tree of the fish plot, whose nodes name the
 * clones.
 */
const MAKERS: Record<string, (el: HTMLElement) => Promise<Plot>> = {
  volcano: async (el) =>
    createVolcano(el, airwayVolcano(await loadAirway(), 8)),
  heatmap: async (el) => createHeatmap(el, markerCorrelation(await loadPbmc())),
  clustermap: async (el) =>
    createClustermap(el, airwayClustermap(await loadAirway())),
  dotplot: async (el) => createDotplot(el, markerDots(await loadPbmc(), 1)),
  violin: async (el) => createViolin(el, markerViolins(await loadPbmc())),
  embedding: async (el) => createEmbedding(el, pbmcCells(await loadPbmc())),
  spatial: async (el) => createSpatial(el, brainSpots(await loadVisium())),
  oncoplot: async (el) => createOncoplot(el, lamlOncoplot(await loadLaml(), 6)),
  lollipop: async (el) => {
    const l = lamlLollipop(await loadLaml());
    return createLollipop(el, {
      data: l.data,
      options: { ...l.options, labelLayout: "beside" },
    });
  },
  km: async (el) => {
    const k = lamlSurvival(await loadLaml());
    return createKm(el, {
      data: k.data,
      options: { ...k.options, showRiskTable: false },
    });
  },
  profile: async (el) => {
    const m = lamlSpectra(await loadSbs(), {
      subtypes: 2,
      cohort: false,
      contextLabels: false,
    });
    return createStack(el, {
      title: m.title,
      subtitle: m.subtitle,
      sizes: m.sizes,
      gap: 4,
      plots: m.panels.map((p) => (cell: HTMLElement) => createProfile(cell, p)),
    });
  },
  fishplot: async (el) => {
    const f = aml1Fishplot(await loadClones());
    // The driver genes of the clones need more room than the tree of a
    // card has, so the card leaves them to the demo.
    const { annotation: _, ...columns } = f.data.columns;
    return createFishplot(el, {
      data: { ...f.data, columns },
      options: { ...f.options, legendPosition: "none" },
    });
  },
  upset: async (el) => createUpset(el, detectedGenes(await loadPbmc())),
  treemap: async (el) =>
    createTreemap(el, airwayTreemap(await loadAirway(), true)),
  network: async (el) => {
    const [s, a] = await Promise.all([loadString(), loadAirway()]);
    return createNetwork(el, stringNetwork(s, a));
  },
  "copy-number": async (el) =>
    createGenome(el, lamlCopyNumber(await loadLamlCn())),
  "copy-number-heatmap": async (el) =>
    createGenome(el, lamlCnHeatmap(await loadLamlCn())),
  gistic: async (el) => createGenome(el, lamlGistic(await loadLamlGistic())),
  manhattan: async (el) => createGenome(el, gwasManhattan(await loadGwas())),
  rainfall: async (el) => {
    const r = brcaRainfall(await loadBrcaSnv());
    // A subtitle of one line leaves the axis title room to show whole.
    const n = r.data.columns.chrom?.length ?? 0;
    const subtitle = `TCGA BRCA TCGA-A8-A08B: ${n.toLocaleString("en-US")} SNVs on hg19`;
    return createGenome(el, { ...r, options: { ...r.options, subtitle } });
  },
  karyotype: async (el) => {
    const k = lamlKaryotype(await loadLamlVariants(), await loadLamlCn());
    // A subtitle of one line leaves the ideograms more of the 300 px.
    const n = k.data.columns.chrom?.length ?? 0;
    const segs = (k.data.meta?.segChrom as string[] | undefined)?.length ?? 0;
    const subtitle = `TCGA LAML on hg19: ${n} variants, ${segs} CBS segments`;
    return createKaryotype(el, { ...k, options: { ...k.options, subtitle } });
  },
  hic: async (el) => createHic(el, contactMap(await loadHic())),
  igv: async (el) => createIgv(el, { options: igvMyc }),
  track: async (el) => {
    const m = typeMeans(await loadPbmc());
    return createStack(el, {
      title: m.title,
      subtitle: m.subtitle,
      sizes: [1, 2],
      gap: 4,
      plots: [
        (cell) => createTrack(cell, m.track),
        (cell) => createClustermap(cell, m.matrix),
      ],
    });
  },
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Ask `get` every 250 ms until it gives a value, for at most `ms`. */
async function poll<T>(get: () => Promise<T | null> | T | null, ms: number) {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    const value = await get();
    if (value !== null) return value;
    await wait(250);
  }
  return null;
}

/**
 * An image centred on a white PNG of `width` by `height` CSS px at the
 * device pixel ratio, scaled down to fit when it is larger. `size` is the
 * image's size in CSS px.
 */
async function letterbox(
  image: CanvasImageSource,
  size: { width: number; height: number },
  width: number,
  height: number,
) {
  const k = window.devicePixelRatio;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * k);
  canvas.height = Math.round(height * k);
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const fit = Math.min(width / size.width, height / size.height, 1);
  const w = size.width * fit * k;
  const h = size.height * fit * k;
  ctx.drawImage(image, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
  return new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
}

/** An SVG string drawn to a PNG of `width` by `height` CSS px. */
async function svgToPNG(svg: string, width: number, height: number) {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return await letterbox(img, img, width, height);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The component's export once it has drawn, as a PNG blob. */
async function capture(
  name: string,
  plot: Plot,
  width: number,
  height: number,
) {
  if (name === "igv") {
    // igv.js loads the genome and its tracks over the network after it
    // starts. The name of the ENCODE track in the SVG export shows the
    // track is in.
    const svg = await poll(() => {
      const s = plot.exportSVG?.() ?? "";
      return s.includes("CTCF ChIP-seq") ? s : null;
    }, 60_000);
    if (!svg) throw new Error("igv.js did not load its tracks");
    await wait(1500);
    return svgToPNG(plot.exportSVG?.() ?? svg, width, height);
  }
  // Every other plot draws within a few frames; the scatter plots fit their
  // view again 120 ms after the last resize.
  await wait(900);
  return plot.exportPNG?.(1) ?? null;
}

/** The PNG as WebP, at the best quality that fits in `maxBytes`. */
async function toWebP(png: Blob, maxBytes: number) {
  const bitmap = await createImageBitmap(png);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  ctx.drawImage(bitmap, 0, 0);
  let out: Blob | null = null;
  let quality = 0.9;
  for (; quality >= 0.4; quality -= 0.05) {
    out = await new Promise<Blob | null>((r) =>
      canvas.toBlob(r, "image/webp", quality),
    );
    if (out && out.size <= maxBytes) break;
  }
  if (out?.type !== "image/webp") {
    throw new Error("this browser does not encode WebP");
  }
  const bytes = new Uint8Array(await out.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return {
    base64: btoa(binary),
    bytes: out.size,
    quality: Math.round(quality * 100) / 100,
    width: bitmap.width,
    height: bitmap.height,
  };
}

/** Render one thumbnail. Called by scripts/landing-thumbnails.mjs. */
async function renderThumbnail(
  name: string,
  width: number,
  height: number,
  maxBytes: number,
) {
  const make = MAKERS[name];
  if (!make) throw new Error(`no thumbnail maker named ${name}`);
  const el = document.createElement("div");
  el.style.cssText = `position:relative;width:${width}px;height:${height}px;`;
  document.body.replaceChildren(el);
  const plot = await make(el);
  try {
    plot.resize(width, height);
    const png = await capture(name, plot, width, height);
    if (!png) throw new Error(`${name} exported nothing`);
    return await toWebP(png, maxBytes);
  } finally {
    plot.destroy();
    document.body.replaceChildren();
  }
}

declare global {
  interface Window {
    renderThumbnail: typeof renderThumbnail;
    thumbnailNames: string[];
  }
}

window.renderThumbnail = renderThumbnail;
window.thumbnailNames = Object.keys(MAKERS);
