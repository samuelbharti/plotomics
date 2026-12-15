/**
 * Dev page. Each demo mounts one component on a fresh element inside #stage;
 * pick it from the dropdown. Most draw real data from docs/data, which the
 * dev server serves at /data/ (see real-data.ts). The scale tests draw far
 * more points than those files hold, built from the same data.
 * The genome viewer loads hg38 and an ENCODE track over the network, and
 * "igv offline test" reads small generated files from dev/fixtures instead.
 *
 * New components: add a `demos.<name>` entry that mounts the factory, with
 * a title and a subtitle that names the data.
 */
import { createClustermap } from "../src/components/clustermap.js";
import { createDotplot } from "../src/components/dotplot.js";
import { createEmbedding } from "../src/components/embedding.js";
import { createFishplot } from "../src/components/fishplot.js";
import { createGenome } from "../src/components/genome.js";
import { createHeatmap } from "../src/components/heatmap.js";
import { createHic } from "../src/components/hic.js";
import { createIgv } from "../src/components/igv.js";
import { createKaryotype } from "../src/components/karyotype.js";
import { createKm } from "../src/components/km.js";
import { createLollipop } from "../src/components/lollipop.js";
import { createNetwork } from "../src/components/network.js";
import { createOncoplot } from "../src/components/oncoplot.js";
import { createProfile } from "../src/components/profile.js";
import { createSpatial } from "../src/components/spatial.js";
import { createTrack } from "../src/components/track.js";
import { createTreemap } from "../src/components/treemap.js";
import { createUpset } from "../src/components/upset.js";
import { createViolin } from "../src/components/violin.js";
import { createVolcano } from "../src/components/volcano.js";
import { createStack } from "../src/core/stack.js";
import { igvDemoOptions } from "./demo-data.js";
import {
  aml1Fishplot,
  airwayClustermap,
  airwayTreemap,
  airwayVolcano,
  brainSpots,
  brcaRainfall,
  cnHeatmapScale,
  cellClustermap,
  cellCorrelation,
  cellGraphScale,
  cellsScale,
  cohortScale,
  contactMap,
  detectedGenes,
  fishplotScale,
  gwasManhattan,
  igvMyc,
  karyotypeScale,
  lamlCnHeatmap,
  lamlCohortKaryotype,
  lamlCohortSegments,
  lamlCopyNumber,
  lamlKaryotype,
  lamlGistic,
  lamlLollipop,
  lamlOncoplot,
  lamlSpectra,
  lamlSpectrum,
  lamlSurvival,
  loadAirway,
  loadClones,
  loadBrcaSnv,
  loadGwas,
  loadHic,
  loadLamlCn,
  loadLamlGistic,
  loadLamlVariants,
  loadLaml,
  loadPanel,
  loadPbmc,
  loadSbs,
  loadString,
  loadStringScale,
  loadVisium,
  lollipopScale,
  manhattanScale,
  markerCorrelation,
  markerDots,
  markerViolins,
  neighbourGraph,
  pbmcCells,
  stringNetwork,
  stringScale,
  segmentsScale,
  typeMeans,
  volcanoScale,
} from "./real-data.js";

interface Instance {
  destroy(): void;
  resize?(w: number, h: number): void;
}
type Demo = (el: HTMLElement) => Instance | Promise<Instance>;

const logSelection = (idx: ArrayLike<number>) =>
  console.log(`selected ${idx.length} points`);

const demos: Record<string, Demo> = {
  volcano: async (el) => createVolcano(el, airwayVolcano(await loadAirway())),
  embedding: async (el) => {
    // Drag from empty space to lasso a group of cells.
    const e = pbmcCells(await loadPbmc());
    return createEmbedding(el, {
      data: e.data,
      options: { ...e.options, onSelect: logSelection },
    });
  },
  "embedding by gene": async (el) =>
    createEmbedding(el, pbmcCells(await loadPbmc(), "LYZ")),
  heatmap: async (el) => createHeatmap(el, markerCorrelation(await loadPbmc())),
  clustermap: async (el) =>
    createClustermap(el, airwayClustermap(await loadAirway())),
  "clustermap of cells": async (el) => {
    const [p, panel] = await Promise.all([loadPbmc(), loadPanel()]);
    return createClustermap(el, cellClustermap(p, panel));
  },
  dotplot: async (el) => createDotplot(el, markerDots(await loadPbmc())),
  violin: async (el) => createViolin(el, markerViolins(await loadPbmc())),
  upset: async (el) => createUpset(el, detectedGenes(await loadPbmc())),
  treemap: async (el) => createTreemap(el, airwayTreemap(await loadAirway())),
  "treemap of responding genes": async (el) =>
    createTreemap(el, airwayTreemap(await loadAirway(), true)),
  network: async (el) => createNetwork(el, neighbourGraph(await loadPbmc())),
  "network of STRING genes": async (el) => {
    const [s, a] = await Promise.all([loadString(), loadAirway()]);
    return createNetwork(el, stringNetwork(s, a));
  },
  track: async (el) => {
    const m = typeMeans(await loadPbmc());
    return createStack(el, {
      title: m.title,
      subtitle: m.subtitle,
      sizes: [1, 3],
      gap: 4,
      plots: [
        (cell) => createTrack(cell, m.track),
        (cell) => createClustermap(cell, m.matrix),
      ],
    });
  },
  oncoplot: async (el) => createOncoplot(el, lamlOncoplot(await loadLaml())),
  lollipop: async (el) => createLollipop(el, lamlLollipop(await loadLaml())),
  km: async (el) => createKm(el, lamlSurvival(await loadLaml())),
  profile: async (el) => createProfile(el, lamlSpectrum(await loadSbs())),
  "profile by FAB subtype": async (el) => {
    const m = lamlSpectra(await loadSbs());
    return createStack(el, {
      title: m.title,
      subtitle: m.subtitle,
      sizes: m.sizes,
      gap: 4,
      plots: m.panels.map((p) => (cell: HTMLElement) => createProfile(cell, p)),
    });
  },
  fishplot: async (el) => createFishplot(el, aml1Fishplot(await loadClones())),
  spatial: async (el) => createSpatial(el, brainSpots(await loadVisium())),
  "spatial by gene": async (el) =>
    createSpatial(el, brainSpots(await loadVisium(), "Mbp")),
  hic: async (el) => createHic(el, contactMap(await loadHic())),
  igv: (el) => createIgv(el, { options: igvMyc }),
  "copy number": async (el) =>
    createGenome(el, lamlCopyNumber(await loadLamlCn())),
  "copy number of a cohort": async (el) =>
    createGenome(el, lamlCohortSegments(await loadLamlCn())),
  gistic: async (el) => createGenome(el, lamlGistic(await loadLamlGistic())),
  manhattan: async (el) => createGenome(el, gwasManhattan(await loadGwas())),
  rainfall: async (el) => createGenome(el, brcaRainfall(await loadBrcaSnv())),
  karyotype: async (el) =>
    createKaryotype(
      el,
      lamlKaryotype(await loadLamlVariants(), await loadLamlCn()),
    ),
  "karyotype of a cohort": async (el) =>
    createKaryotype(el, lamlCohortKaryotype(await loadLamlVariants())),
  "copy number heatmap": async (el) =>
    createGenome(el, lamlCnHeatmap(await loadLamlCn())),

  "volcano scale test": async (el) =>
    createVolcano(el, volcanoScale(await loadAirway())),
  "embedding scale test": async (el) => {
    const e = cellsScale(await loadPbmc());
    return createEmbedding(el, {
      data: e.data,
      options: { ...e.options, onSelect: logSelection },
    });
  },
  "embedding by gene scale test": async (el) =>
    createEmbedding(el, cellsScale(await loadPbmc(), 150_000, "LYZ")),
  "heatmap scale test": async (el) => {
    // 1,000 x 1,000 cells, uploaded as one texture.
    const [p, panel] = await Promise.all([loadPbmc(), loadPanel()]);
    return createHeatmap(el, cellCorrelation(p, panel));
  },
  "network scale test": async (el) =>
    createNetwork(el, cellGraphScale(await loadPbmc())),
  "network STRING scale test": async (el) =>
    createNetwork(el, stringScale(await loadStringScale())),
  "oncoplot scale test": async (el) =>
    createOncoplot(el, cohortScale(await loadLaml())),
  "lollipop scale test": async (el) =>
    createLollipop(el, lollipopScale(await loadLaml())),
  "fishplot scale test": async (el) =>
    createFishplot(el, fishplotScale(await loadClones())),
  "hic scale test": async (el) => createHic(el, contactMap(await loadHic(), 2)),
  "copy number scale test": async (el) =>
    createGenome(el, segmentsScale(await loadLamlCn())),
  "manhattan scale test": async (el) =>
    createGenome(el, manhattanScale(await loadGwas())),
  "karyotype scale test": async (el) =>
    createKaryotype(el, karyotypeScale(await loadLamlVariants())),
  "copy number heatmap scale test": async (el) =>
    createGenome(el, cnHeatmapScale(await loadLamlCn())),
  "igv offline test": (el) =>
    createIgv(el, {
      options: {
        ...igvDemoOptions,
        title: "Genome viewer offline test",
        subtitle:
          "A generated 6 kb reference with two tracks, from dev/fixtures",
      },
    }),
};

const stage = document.getElementById("stage") as HTMLElement;
const picker = document.getElementById("picker") as HTMLSelectElement;
const status = document.getElementById("status") as HTMLElement;
let current: Instance | null = null;
let ro: ResizeObserver | null = null;
// Each mount takes a ticket, so a demo that finishes loading after another
// one was picked removes itself.
let ticket = 0;

async function mount(name: string) {
  ticket += 1;
  const mine = ticket;
  ro?.disconnect();
  ro = null;
  current?.destroy();
  current = null;
  stage.replaceChildren();
  const host = document.createElement("div");
  host.style.cssText = "width:100%;height:100%;";
  stage.appendChild(host);
  status.textContent = ` · loading ${name}`;
  const t0 = performance.now();
  let made: Instance;
  try {
    made = await (demos[name] as Demo)(host);
  } catch (err) {
    if (mine === ticket) status.textContent = ` · ${name} failed: ${err}`;
    throw err;
  }
  if (mine !== ticket) {
    made.destroy();
    return;
  }
  current = made;
  // Drive resize() the way the real hosts do (the anywidget adapter and the
  // htmlwidgets binding both call it). Components that size on resize(),
  // such as the embedding, stay blank without it.
  ro = new ResizeObserver((entries) => {
    const r = entries[0]?.contentRect;
    if (r && r.width > 0) current?.resize?.(r.width, r.height || 480);
  });
  ro.observe(host);
  const ms = (performance.now() - t0).toFixed(0);
  status.textContent = ` · ${name} ready in ${ms} ms, data loading included`;
}

for (const name of Object.keys(demos)) {
  const opt = document.createElement("option");
  opt.value = name;
  opt.textContent = name;
  picker.appendChild(opt);
}
picker.addEventListener("change", () => void mount(picker.value));
void mount(picker.value || "volcano");
