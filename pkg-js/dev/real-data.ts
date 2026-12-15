/**
 * Plots of real data for the landing page, its gallery and the dev page,
 * each with its title and subtitle. The data files are in docs/data, and
 * docs/data/README.md lists their sources and how to rebuild them. Each
 * page serves them at data/ next to the page: the docs deploy copies them
 * there, scripts/landing-thumbnails.mjs serves them there, and the dev
 * server maps /data/ to docs/data (see pkg-js/vite.config.ts). The genome
 * viewer loads hg38 and an ENCODE track over the network instead.
 *
 * Each builder takes the loaded file and returns the data and the options
 * of one plot. The pages add their own options, such as a theme or a
 * callback, on top. The scale tests at the end draw many more points than
 * the files hold, and keep the shape of the real data: most draw from it
 * again with a little jitter, the network test weaves copies of the
 * neighbour graph, and the Hi-C test cuts each bin in two.
 */
import type { ClustermapOptions } from "../src/components/clustermap.js";
import type { DotplotOptions } from "../src/components/dotplot.js";
import type { EmbeddingOptions } from "../src/components/embedding.js";
import type { FishplotOptions } from "../src/components/fishplot.js";
import type { HeatmapOptions } from "../src/components/heatmap.js";
import type { GenomeOptions } from "../src/components/genome.js";
import type { HicOptions } from "../src/components/hic.js";
import type { IgvOptions } from "../src/components/igv-config.js";
import type { KaryotypeOptions } from "../src/components/karyotype.js";
import type { KmOptions } from "../src/components/km.js";
import type { LollipopOptions } from "../src/components/lollipop.js";
import type { NetworkOptions } from "../src/components/network.js";
import {
  type NetworkSizeKey,
  nodeSizeScale,
} from "../src/components/network-core.js";
import type { OncoplotOptions } from "../src/components/oncoplot.js";
import type { ProfileOptions } from "../src/components/profile.js";
import type { SpatialOptions } from "../src/components/spatial.js";
import type { TrackOptions } from "../src/components/track.js";
import type { TreemapOptions } from "../src/components/treemap.js";
import type { UpsetOptions } from "../src/components/upset.js";
import type { ViolinOptions } from "../src/components/violin.js";
import type { VolcanoOptions } from "../src/components/volcano.js";
import type { PlotomicsData } from "../src/core/index.js";
import { seededRandom } from "./demo-data.js";

/** The data and the options of one plot. */
export interface Plot<T> {
  data: PlotomicsData;
  options: Partial<T>;
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

/** docs/data/pbmc.json, written by scripts/demo-data/make_pbmc.py. */
export interface Pbmc {
  barcodes: string[];
  /** x and y of each cell in turn. */
  umap: number[];
  types: string[];
  /** The index of each cell's type in `types`. */
  type: number[];
  lineages: string[];
  lineage: number[];
  nCounts: number[];
  markers: string[];
  markerValues: Record<string, number[]>;
  /** The 49 genes of pbmc-panel.f32, six per cell type, then CD14. */
  panel: string[];
  /** Mean expression of each panel gene, cell types x genes. */
  typeMean: number[][];
  /** Percent of cells that express each panel gene, cell types x genes. */
  typePct: number[][];
  violin: {
    feature: string[];
    group: string[];
    grids: number[];
    density: number[];
    median: number[];
    n: number;
  };
  upset: {
    sets: string[];
    setSizes: number[];
    size: number[];
    membership: number[];
    total: number;
  };
  /** Correlation of the panel genes, in average-linkage order. */
  corr: { genes: string[]; values: number[] };
  /** The neighbour graph, as indices into `barcodes`. */
  edges: { source: number[]; target: number[] };
}

/** docs/data/airway.json, written by scripts/demo-data/make_data.R. */
export interface Airway {
  volcano: {
    gene: string[];
    lfc: number[];
    /** -log10 adjusted p. */
    nlp: number[];
    baseMean: number[];
    chrom: (string | null)[];
  };
  /** The 40 top genes, z-scores of each gene in the 8 samples. */
  heat: {
    genes: string[];
    samples: string[];
    values: number[];
    dex: string[];
    cell: string[];
  };
}

/** One gene of the LAML lollipops in docs/data/laml.json. */
export interface LamlGene {
  gene: string;
  refseq: string;
  length: number;
  domains: { name: string[]; start: number[]; end: number[] };
  position: number[];
  count: number[];
  class: string[];
  label: string[];
}

/** docs/data/laml.json, written by scripts/demo-data/make_data.R. */
export interface Laml {
  onco: {
    genes: string[];
    samples: string[];
    classes: string[];
    /** Genes x samples, 0 unaltered, k for `classes[k - 1]`. */
    codes: number[];
    tmb: number[];
    fab: number[];
    fabLevels: string[];
  };
  lollipops: LamlGene[];
  km: {
    time: number[];
    surv: number[];
    lower: number[];
    upper: number[];
    group: string[];
    groups: string[];
    riskTimes: number[];
    riskCounts: number[];
    censorTime: number[];
    censorSurv: number[];
    censorGroup: string[];
    patients: number;
    pLabel: string;
  };
}

/** docs/data/aml1-clones.json, written by scripts/demo-data/make_clonevol.R. */
export interface Aml1Clones {
  /** The samples, "P" and "R", and their names. */
  samples: string[];
  sampleNames: string[];
  clones: {
    id: string[];
    /** The parent of each clone; null for the founding clone. */
    parent: (string | null)[];
    /** The colour clonevol gives each clone. */
    color: string[];
    /** The cell fraction of each clone in each sample, in percent. */
    fraction: number[][];
  };
  /** The variants, with their cluster and their VAF in percent. */
  variants: {
    cluster: string[];
    gene: string[];
    driver: boolean[];
    vafP: number[];
    vafR: number[];
  };
}

/** One group of TCGA LAML patients in docs/data/sbs.json. */
export interface SbsSet {
  name: string;
  patients: number;
  snvs: number;
  /** SNVs in each of the 96 contexts. */
  counts: number[];
}

/** docs/data/sbs.json, written by scripts/demo-data/make_laml_sbs.py. */
export interface Sbs {
  label: string[];
  group: string[];
  genome: string;
  /** The whole cohort first, then each FAB subtype. */
  sets: SbsSet[];
}

/** docs/data/hic.json, written by scripts/demo-data/make_hic.py. */
export interface HicRegion {
  chrom: string;
  start: number;
  binSize: number;
  n: number;
  /** The balancing weight of each bin; null for a masked bin. */
  weight: (number | null)[];
}

/** The Micro-C region: hic.json and the counts of hic-counts.u16. */
export interface Hic {
  region: HicRegion;
  /** The upper triangle, row by row: bin i with bins i to n - 1. */
  counts: Uint16Array;
}

/** docs/data/visium.json, written by scripts/demo-data/make_visium.py. */
export interface Visium {
  /** Spot centres, in the pixels of visium-hne.jpg. */
  x: number[];
  y: number[];
  regions: string[];
  /** The index of each spot's region in `regions`. */
  region: number[];
  genes: Record<string, number[]>;
  spotDiameter: number;
  image: { width: number; height: number };
}

/** STRING edges as indices into the genes, with their combined score. */
export interface StringEdges {
  a: number[];
  b: number[];
  score: number[];
}

/**
 * docs/data/string.json, written by scripts/demo-data/make_string.py: the
 * STRING network of the airway genes that pass the cutoffs, from the API.
 */
export interface StringNet {
  version: string;
  species: number;
  /** The least combined score of an edge, from 0 to 1000. */
  requiredScore: number;
  networkType: string;
  /** The cutoffs of the genes: adjusted p below, |log2 FC| at least. */
  padj: number;
  lfc: number;
  /** The genes STRING maps, with their STRING ids. */
  genes: string[];
  stringId: string[];
  /** Combined scores from 0 to 1. */
  edges: StringEdges;
}

/**
 * docs/data/string-scale.json, written by scripts/demo-data/make_string.py:
 * the airway genes at adjusted p < `padj` with a STRING partner, from the
 * bulk links file.
 */
export interface StringScale {
  version: string;
  species: number;
  requiredScore: number;
  padj: number;
  genes: string[];
  lfc: number[];
  /** Combined scores from 0 to 1000. */
  edges: StringEdges;
}

/** docs/data/laml-cn.json, written by scripts/demo-data/make_laml_cn.py. */
export interface LamlCn {
  genome: string;
  /** The CBS segments of one patient. */
  sample: {
    name: string;
    chrom: string[];
    start: number[];
    end: number[];
    probes: number[];
    /** The mean log2 ratio of each segment. */
    value: number[];
  };
  /** The CBS segments of the cohort. */
  cohort: {
    samples: string[];
    /** The index of each segment's patient in `samples`. */
    sample: number[];
    chrom: string[];
    start: number[];
    end: number[];
    markers: number[];
    value: number[];
  };
}

/** docs/data/laml-gistic.json, written by scripts/demo-data/make_laml_cn.py. */
export interface LamlGistic {
  genome: string;
  /** The regions of scores.gistic, amplifications ("Amp") and deletions ("Del"). */
  scores: {
    type: string[];
    chrom: string[];
    start: number[];
    end: number[];
    gscore: number[];
    /** -log10 q-value. */
    nlq: number[];
  };
  /** The peaks of all_lesions.conf_99.txt, with their wide peak limits. */
  peaks: {
    type: string[];
    cytoband: string[];
    chrom: string[];
    start: number[];
    end: number[];
    peakStart: number[];
    peakEnd: number[];
    q: number[];
    /** The genes in each wide peak. */
    genes: string[][];
  };
}

/** brca-snv.json: the SNVs of one breast cancer, in the order of the MAF. */
export interface BrcaSnv {
  sample: string;
  genome: string;
  chrom: string[];
  pos: number[];
  ref: string[];
  alt: string[];
  /** The kataegis foci of the SNVs, as kataegis() of the Python package finds them. */
  kataegis?: {
    chrom: string[];
    start: number[];
    end: number[];
    size: number[];
    snvs: number[];
  };
}

/** gwas-t2d.json: the study and the layout of gwas-t2d.bin. */
export interface GwasMeta {
  study: string;
  trait: string;
  samples: number;
  genome: string;
  /** The variants of the whole file. */
  variants: number;
  chromosomes: string[];
  /** The variants of each chromosome in the extract. */
  counts: number[];
  /** The rsID of each variant with p < 1e-5, by its index. */
  rsidAt: number[];
  rsid: string[];
}

/** The GWAS extract: one entry per variant, by chromosome and position. */
export interface Gwas {
  meta: GwasMeta;
  chrom: string[];
  pos: Uint32Array;
  /** -log10 p. */
  nlp: Float32Array;
  /** The rsID, empty for a variant with p of 1e-5 or more. */
  rsid: string[];
}

const cache = new Map<string, Promise<unknown>>();

/** Fetch a file of data/ next to the page once, and read it with `read`. */
function load<T>(name: string, read: (r: Response) => Promise<T>) {
  let file = cache.get(name) as Promise<T> | undefined;
  if (!file) {
    file = fetch(new URL(`data/${name}`, document.baseURI)).then((r) => {
      if (!r.ok) throw new Error(`data/${name}: ${r.status}`);
      return read(r);
    });
    // A failed fetch is not kept, so the next call tries again.
    file.catch(() => cache.delete(name));
    cache.set(name, file);
  }
  return file;
}

export const loadPbmc = () => load<Pbmc>("pbmc.json", (r) => r.json());
export const loadAirway = () => load<Airway>("airway.json", (r) => r.json());
export const loadLaml = () => load<Laml>("laml.json", (r) => r.json());
export const loadClones = () =>
  load<Aml1Clones>("aml1-clones.json", (r) => r.json());
export const loadSbs = () => load<Sbs>("sbs.json", (r) => r.json());
/** The panel genes of every cell, cells x genes, as in pbmc.json `panel`. */
export const loadPanel = () =>
  load("pbmc-panel.f32", async (r) => new Float32Array(await r.arrayBuffer()));
export const loadVisium = () => load<Visium>("visium.json", (r) => r.json());
export const loadLamlCn = () => load<LamlCn>("laml-cn.json", (r) => r.json());
export const loadLamlGistic = () =>
  load<LamlGistic>("laml-gistic.json", (r) => r.json());
export const loadBrcaSnv = () =>
  load<BrcaSnv>("brca-snv.json", (r) => r.json());
export const loadLamlVariants = () =>
  load<LamlVariants>("laml-variants.json", (r) => r.json());
/** The type 2 diabetes GWAS extract of gwas-t2d.json and gwas-t2d.bin. */
export async function loadGwas(): Promise<Gwas> {
  const [meta, buf] = await Promise.all([
    load<GwasMeta>("gwas-t2d.json", (r) => r.json()),
    load("gwas-t2d.bin", (r) => r.arrayBuffer()),
  ]);
  return readGwas(meta, buf);
}

/** The GWAS extract from gwas-t2d.json and the bytes of gwas-t2d.bin. */
export function readGwas(meta: GwasMeta, buf: ArrayBuffer): Gwas {
  const n = meta.counts.reduce((a, b) => a + b, 0);
  const pos = new Uint32Array(buf, 0, n);
  const milli = new Uint16Array(buf, 4 * n, n);
  const nlp = new Float32Array(n);
  for (let i = 0; i < n; i += 1) nlp[i] = (milli[i] as number) / 1000;
  const chrom: string[] = new Array(n);
  let i = 0;
  meta.counts.forEach((c, k) => {
    for (let j = 0; j < c; j += 1) chrom[i++] = meta.chromosomes[k] as string;
  });
  const rsid: string[] = new Array(n).fill("");
  meta.rsidAt.forEach((at, k) => {
    rsid[at] = meta.rsid[k] as string;
  });
  return { meta, chrom, pos, nlp, rsid };
}
export async function loadHic(): Promise<Hic> {
  const [region, counts] = await Promise.all([
    load<HicRegion>("hic.json", (r) => r.json()),
    load("hic-counts.u16", async (r) => new Uint16Array(await r.arrayBuffer())),
  ]);
  return { region, counts };
}
export const loadString = () => load<StringNet>("string.json", (r) => r.json());
export const loadStringScale = () =>
  load<StringScale>("string-scale.json", (r) => r.json());

const count = (n: number) => n.toLocaleString("en-US");
const PBMC = (p: Pbmc) => `PBMC 3k, ${count(p.barcodes.length)} cells`;

// ---------------------------------------------------------------------------
// PBMC 3k
// ---------------------------------------------------------------------------

/**
 * The cells on the UMAP, coloured by cell type, or by the expression of one
 * of `p.markers` when `gene` names one.
 */
export function pbmcCells(p: Pbmc, gene?: string): Plot<EmbeddingOptions> {
  const n = p.barcodes.length;
  const x = new Float32Array(n);
  const y = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    x[i] = p.umap[2 * i] as number;
    y[i] = p.umap[2 * i + 1] as number;
  }
  const values = gene ? p.markerValues[gene] : undefined;
  if (gene && values) {
    return {
      data: {
        columns: { x, y, color: Float32Array.from(values), label: p.barcodes },
      },
      options: {
        colorMode: "continuous",
        title: `${gene} expression in blood cells`,
        subtitle: `${PBMC(p)}, UMAP, log-normalised expression`,
      },
    };
  }
  return {
    data: {
      columns: {
        x,
        y,
        color: p.type.map((k) => p.types[k] as string),
        label: p.barcodes,
      },
    },
    options: {
      colorMode: "categorical",
      categories: p.types,
      title: "Peripheral blood cell types",
      subtitle: `${PBMC(p)}, UMAP`,
    },
  };
}

/** The correlation of the panel genes, after graph smoothing. */
export function markerCorrelation(p: Pbmc): Plot<HeatmapOptions> {
  const n = p.corr.genes.length;
  return {
    data: {
      columns: { values: Float32Array.from(p.corr.values) },
      meta: {
        nrows: n,
        ncols: n,
        rowLabels: p.corr.genes,
        colLabels: p.corr.genes,
      },
    },
    options: {
      colormap: "rdbu",
      vmin: -1,
      vmax: 1,
      legendTitle: "correlation",
      title: "Correlation of marker genes",
      subtitle: `PBMC 3k, ${n} genes, each cell averaged with its graph neighbours`,
    },
  };
}

/** The cells sorted by cell type, then by UMAP x. */
function cellOrder(p: Pbmc): number[] {
  return p.barcodes
    .map((_, i) => i)
    .sort(
      (a, b) =>
        (p.type[a] as number) - (p.type[b] as number) ||
        (p.umap[2 * a] as number) - (p.umap[2 * b] as number),
    );
}

/**
 * The panel genes across single cells: genes in rows, cells clustered
 * within each cell type, with lineage and count strips.
 */
export function cellClustermap(
  p: Pbmc,
  panel: Float32Array,
): Plot<ClustermapOptions> {
  const genes = p.panel.length;
  const cells = p.barcodes.length;
  // The panel file is cells x genes; the plot puts genes in rows.
  const values = new Float32Array(genes * cells);
  for (let i = 0; i < cells; i += 1) {
    for (let j = 0; j < genes; j += 1) {
      values[j * cells + i] = panel[i * genes + j] as number;
    }
  }
  return {
    data: {
      columns: { values },
      meta: {
        nrows: genes,
        ncols: cells,
        rowLabels: p.panel,
        colLabels: p.barcodes,
      },
    },
    options: {
      zScore: true,
      vmin: -2.5,
      vmax: 2.5,
      colSplit: {
        values: p.type.map((k) => p.types[k] as string),
        levels: p.types,
      },
      colAnnotations: [
        {
          name: "lineage",
          values: p.lineage.map((k) => p.lineages[k] as string),
        },
        { name: "counts", values: p.nCounts },
      ],
      title: "Marker genes across single cells",
      subtitle: `${PBMC(p)}, ${genes} genes, z-score, cells clustered within each type`,
    },
  };
}

/**
 * The share of cells that express each panel gene and its mean, by cell
 * type. With `perType`, only the first `perType` genes of each type's six.
 */
export function markerDots(p: Pbmc, perType = 6): Plot<DotplotOptions> {
  const keep = p.panel
    .map((g, j) => ({ g, j }))
    .filter(({ j }) => j >= 48 || j % 6 < perType);
  const gene: string[] = [];
  const cluster: string[] = [];
  const pct: number[] = [];
  const value: number[] = [];
  for (const { g, j } of keep) {
    p.types.forEach((t, k) => {
      gene.push(g);
      cluster.push(t);
      pct.push(p.typePct[k]?.[j] as number);
      value.push(p.typeMean[k]?.[j] as number);
    });
  }
  return {
    data: {
      columns: { gene, cluster, pct, value },
      meta: {
        genes: keep.map(({ g }) => g),
        clusters: p.types,
        valueLabel: "mean expression",
        sizeLabel: "% of cells",
      },
    },
    options: {
      title: "Marker genes by cell type",
      subtitle: `${PBMC(p)}. Dot size is the share of cells that express the gene.`,
    },
  };
}

/** The densities of the seven markers in each cell type. */
export function markerViolins(p: Pbmc): Plot<ViolinOptions> {
  const v = p.violin;
  return {
    data: {
      columns: { feature: v.feature, group: v.group },
      meta: {
        grid: Array.from({ length: v.n }, (_, k) => k / (v.n - 1)),
        grids: v.grids,
        density: v.density,
        median: v.median,
        features: p.markers,
        groups: p.types,
      },
    },
    options: {
      title: "Marker gene expression by cell type",
      subtitle: `${PBMC(p)}, log-normalised expression`,
    },
  };
}

/** The genes detected in each cell type, as sets. */
export function detectedGenes(p: Pbmc): Plot<UpsetOptions> {
  const u = p.upset;
  return {
    data: {
      columns: { size: u.size },
      meta: {
        sets: u.sets,
        setSizes: u.setSizes,
        membership: u.membership,
        total: u.total,
      },
    },
    options: {
      title: "Genes detected in each cell type",
      subtitle: `PBMC 3k, ${count(u.total)} genes, each in at least 20% of the cells of a type`,
    },
  };
}

/** The cells' neighbour graph, placed on the UMAP. */
export function neighbourGraph(p: Pbmc): Plot<NetworkOptions> {
  const n = p.barcodes.length;
  const ids = p.barcodes;
  return {
    data: {
      columns: {
        id: ids,
        x: Array.from({ length: n }, (_, i) => p.umap[2 * i] as number),
        y: Array.from({ length: n }, (_, i) => p.umap[2 * i + 1] as number),
        source: p.edges.source.map((i) => ids[i] as string),
        target: p.edges.target.map((i) => ids[i] as string),
      },
      meta: {
        nodeGroup: p.type.map((k) => p.types[k] as string),
        nodeGroupLevels: p.types,
      },
    },
    options: {
      // Barcodes say nothing to a reader, so no node gets a label.
      labelThreshold: 100,
      title: "Neighbour graph of the cells",
      subtitle: `${PBMC(p)}, ${count(p.edges.source.length)} edges, placed on the UMAP`,
    },
  };
}

/**
 * Cell type means of the panel genes, clustered, under a track of the
 * number of cells of each type: the two parts of a stack.
 */
export function typeMeans(p: Pbmc): {
  track: Plot<TrackOptions>;
  matrix: Plot<ClustermapOptions>;
  title: string;
  subtitle: string;
} {
  const genes = p.panel.length;
  const k = p.types.length;
  const mean = new Float32Array(genes * k);
  for (let g = 0; g < genes; g += 1) {
    for (let t = 0; t < k; t += 1) {
      mean[g * k + t] = p.typeMean[t]?.[g] as number;
    }
  }
  const cells = p.types.map((_, t) => p.type.filter((x) => x === t).length);
  return {
    track: {
      data: { columns: { y: cells, label: p.types } },
      options: { yLabel: "cells" },
    },
    matrix: {
      data: {
        columns: { values: mean },
        meta: {
          nrows: genes,
          ncols: k,
          rowLabels: p.panel,
          colLabels: p.types,
        },
      },
      options: { zScore: true },
    },
    title: "Cell type means with cell counts",
    subtitle: `${PBMC(p)}, ${genes} marker genes, z-score of each gene`,
  };
}

// ---------------------------------------------------------------------------
// airway
// ---------------------------------------------------------------------------

/** The DESeq2 result of dexamethasone against untreated. */
export function airwayVolcano(a: Airway, labelTopN = 20): Plot<VolcanoOptions> {
  const v = a.volcano;
  return {
    data: { columns: { x: v.lfc, y: v.nlp, label: v.gene } },
    options: {
      labelTopN,
      xLabel: "log2 fold change, treated vs untreated",
      yLabel: "-log10 adjusted p-value",
      title: "Dexamethasone response in airway cells",
      subtitle: `airway smooth muscle cells, DESeq2, ${count(v.gene.length)} genes`,
    },
  };
}

/**
 * The tested genes by chromosome, and in each by their response: up, down
 * or no change at adjusted p < 0.05. Tile area is log2 of the mean count.
 * With `strong`, only the genes that change at least four-fold, by
 * chromosome, with tile area -log10 adjusted p: few enough tiles to name.
 */
export function airwayTreemap(a: Airway, strong = false): Plot<TreemapOptions> {
  const v = a.volcano;
  const id = ["root"];
  const parent = [""];
  const value = [0];
  const labels = [strong ? "Responding genes" : "Tested genes"];
  const chroms = [
    ...Array.from({ length: 22 }, (_, i) => String(i + 1)),
    "X",
    "Y",
    "MT",
  ];
  const response = strong ? [] : ["up", "down", "no change"];
  for (const c of chroms) {
    id.push(`c${c}`);
    parent.push("root");
    value.push(0);
    labels.push(`chr${c}`);
    response.forEach((d, k) => {
      id.push(`c${c}d${k}`);
      parent.push(`c${c}`);
      value.push(0);
      labels.push(d);
    });
  }
  const known = new Set(chroms);
  const cutoff = -Math.log10(0.05);
  let genes = 0;
  for (let i = 0; i < v.gene.length; i += 1) {
    const c = String(v.chrom[i]);
    if (!known.has(c)) continue;
    const lfc = v.lfc[i] as number;
    const nlp = v.nlp[i] as number;
    if (strong && !(nlp > cutoff && Math.abs(lfc) >= 2)) continue;
    const k = nlp > cutoff ? (lfc > 0 ? 0 : 1) : 2;
    id.push(`g${i}`);
    parent.push(strong ? `c${c}` : `c${c}d${k}`);
    value.push(strong ? nlp : Math.log2(1 + (v.baseMean[i] as number)));
    labels.push(v.gene[i] as string);
    genes += 1;
  }
  return {
    data: { columns: { id, parent, value }, meta: { labels } },
    options: strong
      ? {
          title: "Genes that respond to dexamethasone",
          subtitle: `airway, ${count(genes)} genes at adjusted p < 0.05 and at least 4-fold, area -log10 p`,
        }
      : {
          title: "Tested genes by chromosome",
          subtitle: `airway, ${count(genes)} genes, by response to dexamethasone`,
        },
  };
}

/** The 40 top genes in the 8 samples, clustered, with treatment strips. */
export function airwayClustermap(a: Airway): Plot<ClustermapOptions> {
  const h = a.heat;
  const dex = h.dex.map((d) => (d === "trt" ? "treated" : "untreated"));
  return {
    data: {
      columns: { values: Float32Array.from(h.values) },
      meta: {
        nrows: h.genes.length,
        ncols: h.samples.length,
        rowLabels: h.genes,
        colLabels: h.cell.map((c, j) => `${c} ${dex[j]}`),
      },
    },
    options: {
      colormap: "rdbu",
      legendTitle: "z-score",
      colAnnotations: [
        { name: "dexamethasone", values: dex },
        { name: "cell line", values: h.cell },
      ],
      title: "Top dexamethasone genes by sample",
      subtitle: `airway, ${h.genes.length} genes, variance-stabilised counts, z-score of each gene`,
    },
  };
}

/**
 * A STRING network of `genes` for the network component: the genes with
 * at least one partner, coloured by `lfc`, with a node area that grows
 * with the number of partners, from a radius of 3 px to 12, a key of
 * those sizes, and edges as wide as their score. The `hubs` genes with the
 * most partners keep their labels at every zoom.
 */
function stringGraph(
  genes: readonly string[],
  lfc: (i: number) => number,
  edges: StringEdges,
  scoreScale: number,
  hubs: number,
): {
  data: PlotomicsData;
  hubs: string[];
  nodes: number;
  sizeKey: NetworkSizeKey;
} {
  const degree = new Int32Array(genes.length);
  for (const i of edges.a) degree[i] = (degree[i] as number) + 1;
  for (const i of edges.b) degree[i] = (degree[i] as number) + 1;
  const keep = genes.map((_, i) => i).filter((i) => (degree[i] as number) > 0);
  const name = (i: number) => genes[i] as string;
  const top = [...keep]
    .sort(
      (x, y) =>
        (degree[y] as number) - (degree[x] as number) ||
        name(x).localeCompare(name(y)),
    )
    .slice(0, hubs)
    .map(name);
  const sizes = nodeSizeScale(
    keep.map((i) => degree[i] as number),
    [3, 12],
    "STRING partners",
  );
  return {
    data: {
      columns: {
        id: keep.map(name),
        value: keep.map(lfc),
        size: sizes.radii,
        source: edges.a.map(name),
        target: edges.b.map(name),
        weight: edges.score.map((s) => s / scoreScale),
      },
    },
    hubs: top,
    nodes: keep.length,
    sizeKey: sizes.key,
  };
}

/**
 * The STRING network of the genes that respond to dexamethasone, coloured
 * by their log2 fold change, with the 11 genes of the most partners named.
 */
export function stringNetwork(s: StringNet, a: Airway): Plot<NetworkOptions> {
  const lfc = new Map(a.volcano.gene.map((g, i) => [g, a.volcano.lfc[i]]));
  const g = stringGraph(
    s.genes,
    (i) => lfc.get(s.genes[i] as string) ?? Number.NaN,
    s.edges,
    1,
    11,
  );
  return {
    data: g.data,
    options: {
      colormap: "rdbu",
      vmax: 4,
      legendTitle: "log2 fold change",
      selectLabels: g.hubs,
      sizeKey: g.sizeKey,
      labelThreshold: 6,
      title: "STRING network of the dexamethasone genes",
      subtitle: `airway, ${count(g.nodes)} genes at adjusted p < ${s.padj} and |log2 FC| \u2265 ${s.lfc} with a STRING ${s.version} partner at score \u2265 ${s.requiredScore / 1000}`,
    },
  };
}

// ---------------------------------------------------------------------------
// TCGA LAML
// ---------------------------------------------------------------------------

/** A maftools class name as text: "Missense_Mutation" as "Missense Mutation". */
const className = (c: string) => c.replace(/_/g, " ");

/** The `ngenes` most mutated genes by patient, with the FAB subtype. */
export function lamlOncoplot(l: Laml, ngenes = 25): Plot<OncoplotOptions> {
  const o = l.onco;
  const nrows = Math.min(ngenes, o.genes.length);
  const ncols = o.samples.length;
  const codes = o.codes.slice(0, nrows * ncols);
  const freq = Array.from({ length: nrows }, (_, g) => {
    let hit = 0;
    for (let s = 0; s < ncols; s += 1) {
      if ((codes[g * ncols + s] as number) > 0) hit += 1;
    }
    return (100 * hit) / ncols;
  });
  return {
    data: {
      columns: { codes, tmb: o.tmb, freq },
      meta: {
        nrows,
        ncols,
        genes: o.genes.slice(0, nrows),
        samples: o.samples,
        classes: o.classes.map(className),
        annotations: [
          { name: "FAB subtype", levels: o.fabLevels, codes: o.fab },
        ],
      },
    },
    options: {
      xLabel: "patients",
      title: "Mutated genes in acute myeloid leukaemia",
      subtitle: `TCGA LAML, ${nrows} genes by ${ncols} patients`,
    },
  };
}

/** The variants of one gene along its protein, over its domains. */
export function lamlLollipop(l: Laml, gene = "DNMT3A"): Plot<LollipopOptions> {
  const g = l.lollipops.find((x) => x.gene === gene) ?? l.lollipops[0];
  if (!g) throw new Error("laml.json has no lollipops");
  const variants = g.count.reduce((s, c) => s + c, 0);
  // The classes of this gene, in the order of the oncoplot's classes.
  const classes = l.onco.classes.filter((c) => g.class.includes(c));
  return {
    data: {
      columns: {
        position: g.position,
        count: g.count,
        class: g.class.map(className),
        label: g.label,
      },
      meta: {
        length: g.length,
        gene: g.gene,
        classes: classes.map(className),
        domains: g.domains.name.map((name, i) => ({
          name: name.replace(/_/g, " "),
          start: g.domains.start[i],
          end: g.domains.end[i],
        })),
      },
    },
    options: {
      title: `${g.gene} mutations along the protein`,
      subtitle: `TCGA LAML, ${variants} variants on ${g.refseq} (${count(g.length)} aa)`,
    },
  };
}

/** Overall survival by FAB subtype. */
export function lamlSurvival(l: Laml): Plot<KmOptions> {
  const k = l.km;
  return {
    data: {
      columns: {
        time: k.time,
        surv: k.surv,
        lower: k.lower,
        upper: k.upper,
        group: k.group,
      },
      meta: {
        groups: k.groups,
        riskTimes: k.riskTimes,
        riskCounts: k.riskCounts,
        censorTime: k.censorTime,
        censorSurv: k.censorSurv,
        censorGroup: k.censorGroup,
      },
    },
    options: {
      showCI: false,
      xLabel: "months since diagnosis",
      legendTitle: "FAB subtype",
      title: "Overall survival by FAB subtype",
      subtitle: `TCGA LAML, ${k.patients} patients, ${k.pLabel}`,
    },
  };
}

// ---------------------------------------------------------------------------
// Type 2 diabetes GWAS
// ---------------------------------------------------------------------------

/** -log10 of the genome-wide significance threshold, 5e-8. */
const GWS = -Math.log10(5e-8);

/**
 * The lead variant of each locus: of the variants over `cut`, the one with
 * the smallest p-value, then the next one more than `window` bp from every
 * lead before it on its chromosome, and so on.
 */
export function leadVariants(
  chrom: readonly string[],
  pos: ArrayLike<number>,
  nlp: ArrayLike<number>,
  cut = GWS,
  window = 500_000,
): number[] {
  const hits: number[] = [];
  for (let i = 0; i < nlp.length; i += 1) {
    if ((nlp[i] as number) > cut) hits.push(i);
  }
  hits.sort((a, b) => (nlp[b] as number) - (nlp[a] as number));
  const leads: number[] = [];
  for (const i of hits) {
    const near = leads.some(
      (j) =>
        chrom[j] === chrom[i] &&
        Math.abs((pos[j] as number) - (pos[i] as number)) <= window,
    );
    if (!near) leads.push(i);
  }
  return leads;
}

/** The Manhattan plot of the GWAS, its lead variants labelled by rsID. */
export function gwasManhattan(g: Gwas): Plot<GenomeOptions> {
  const leads = leadVariants(g.chrom, g.pos, g.nlp).filter((i) => g.rsid[i]);
  return {
    data: {
      columns: {
        chrom: g.chrom,
        start: g.pos,
        value: g.nlp,
        label: g.rsid,
      },
      meta: {
        labelChrom: leads.map((i) => g.chrom[i]),
        labelPos: leads.map((i) => g.pos[i]),
        labelText: leads.map((i) => g.rsid[i]),
        labelValue: leads.map((i) => g.nlp[i]),
      },
    },
    options: {
      kind: "points",
      assembly: "hg38",
      pointSize: 3,
      refLines: [
        { y: GWS, label: "p = 5e-8" },
        { y: 5, label: "p = 1e-5" },
      ],
      xLabel: "chromosome",
      yLabel: "-log10 p",
      title: "Type 2 diabetes GWAS",
      subtitle: `GWAS Catalog ${g.meta.study}, ${count(g.meta.samples)} UK Biobank participants, ${count(g.pos.length)} of ${count(g.meta.variants)} variants on hg38`,
    },
  };
}

/**
 * The variants of the GWAS drawn again to `n`: each a variant of the
 * extract, with its position moved by about 50 kb and its -log10 p by
 * about 5%.
 */
export function manhattanScale(g: Gwas, n = 1_000_000): Plot<GenomeOptions> {
  const r = seededRandom(91);
  const z = normals(93);
  const m = g.pos.length;
  const chrom: string[] = new Array(n);
  const start = new Float64Array(n);
  const value = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const k = Math.floor(r() * m);
    chrom[i] = g.chrom[k] as string;
    start[i] = Math.max(1, Math.round((g.pos[k] as number) + 5e4 * z()));
    value[i] = Math.max(0, (g.nlp[k] as number) * (1 + 0.05 * z()));
  }
  return {
    data: { columns: { chrom, start, value } },
    options: {
      kind: "points",
      assembly: "hg38",
      pointSize: 3,
      refLines: [{ y: GWS, label: "p = 5e-8" }],
      xLabel: "chromosome",
      yLabel: "-log10 p",
      title: "Manhattan scale test",
      subtitle: `${count(n)} variants drawn from the type 2 diabetes GWAS (${g.meta.study}), moved by about 50 kb`,
    },
  };
}

// ---------------------------------------------------------------------------
// Rainfall plot of a breast cancer
// ---------------------------------------------------------------------------

/** The six classes of single base substitutions, on the pyrimidine strand. */
export const SNV_CLASSES = ["C>A", "C>G", "C>T", "T>A", "T>C", "T>G"];
const COMPLEMENT: Record<string, string> = { A: "T", C: "G", G: "C", T: "A" };

/**
 * The class of a substitution read on the pyrimidine strand, so that G>T
 * reads C>A; null for anything but one base to another.
 */
export function snvClass(ref: string, alt: string): string | null {
  const r = ref.toUpperCase();
  const a = alt.toUpperCase();
  if (!COMPLEMENT[r] || !COMPLEMENT[a] || r === a) return null;
  return r === "C" || r === "T"
    ? `${r}>${a}`
    : `${COMPLEMENT[r]}>${COMPLEMENT[a]}`;
}

/**
 * The rainfall plot of a tumour: each SNV at its distance to the SNV
 * before it on its chromosome, on a log scale, coloured by class. The
 * first SNV of each chromosome has none before it and is left out.
 */
export function brcaRainfall(b: BrcaSnv): Plot<GenomeOptions> {
  const order = b.pos
    .map((_, i) => i)
    .sort(
      (i, j) =>
        (b.chrom[i] as string).localeCompare(b.chrom[j] as string) ||
        (b.pos[i] as number) - (b.pos[j] as number),
    );
  const chrom: string[] = [];
  const start: number[] = [];
  const value: number[] = [];
  const group: string[] = [];
  const label: string[] = [];
  order.forEach((i, k) => {
    const prev = order[k - 1];
    if (prev === undefined || b.chrom[prev] !== b.chrom[i]) return;
    const d = (b.pos[i] as number) - (b.pos[prev] as number);
    const cls = snvClass(b.ref[i] as string, b.alt[i] as string);
    if (!(d > 0) || !cls) return;
    chrom.push(b.chrom[i] as string);
    start.push(b.pos[i] as number);
    value.push(d);
    group.push(cls);
    label.push(`${b.ref[i]}>${b.alt[i]}`);
  });
  // The kataegis foci found by kataegis() of the Python package, the one
  // with the most SNVs first, so its label goes first.
  const k = b.kataegis;
  const foci = k
    ? k.snvs
        .map((_, i) => i)
        .sort((i, j) => (k.snvs[j] as number) - (k.snvs[i] as number))
    : [];
  const sizeText = (bp: number) =>
    bp < 1000
      ? `${bp.toFixed(0)} bp`
      : bp < 1e6
        ? `${(bp / 1e3).toFixed(1)} kb`
        : `${(bp / 1e6).toFixed(1)} Mb`;
  const regions = k
    ? {
        regionChrom: foci.map((i) => k.chrom[i] as string),
        regionStart: foci.map((i) => k.start[i] as number),
        regionEnd: foci.map((i) => k.end[i] as number),
        regionText: foci.map(
          (i) => `chr${k.chrom[i]}, ${sizeText(k.size[i] as number)}`,
        ),
      }
    : {};
  return {
    data: {
      columns: { chrom, start, value, group, label },
      meta: { groups: SNV_CLASSES, ...regions },
    },
    options: {
      kind: "points",
      yScale: "log",
      assembly: "hg19",
      pointSize: 5,
      xLabel: "chromosome",
      yLabel: "intermutation distance (bp)",
      legendTitle: "substitution",
      title: "Rainfall plot of a breast cancer",
      subtitle: `TCGA BRCA ${b.sample}, ${count(value.length)} SNVs on hg19, coloured by substitution class`,
    },
  };
}

// ---------------------------------------------------------------------------
// TCGA LAML copy number
// ---------------------------------------------------------------------------

/** The CBS segments of one patient along the genome. */
export function lamlCopyNumber(c: LamlCn): Plot<GenomeOptions> {
  const s = c.sample;
  return {
    data: {
      columns: {
        chrom: s.chrom,
        start: s.start,
        end: s.end,
        value: s.value,
        label: s.chrom.map(() => s.name),
      },
    },
    options: {
      assembly: "hg19",
      xLabel: "chromosome",
      yLabel: "log2 copy number ratio",
      title: `Copy number of ${s.name}`,
      subtitle: `TCGA LAML, ${count(s.chrom.length)} CBS segments of one patient on ${c.genome}`,
    },
  };
}

/** The CBS segments of every patient of the cohort, overlaid. */
export function lamlCohortSegments(c: LamlCn): Plot<GenomeOptions> {
  const k = c.cohort;
  const name = k.sample.map((i) => k.samples[i] as string);
  return {
    data: {
      columns: {
        chrom: k.chrom,
        start: k.start,
        end: k.end,
        value: k.value,
        label: name,
        group: name,
      },
    },
    options: {
      assembly: "hg19",
      segmentWidth: 2,
      xLabel: "chromosome",
      yLabel: "segment mean",
      title: "Copy number of an AML cohort",
      subtitle: `TCGA LAML, ${count(k.chrom.length)} CBS segments of ${k.samples.length} patients on ${c.genome}`,
    },
  };
}

/** The q-value under which a GISTIC region counts as significant. */
const GISTIC_Q = 0.25;

/**
 * The GISTIC G-scores of the cohort: amplifications above the axis and
 * deletions below it, the regions with q < 0.25 in full colour, a line at
 * the lowest G-score that reaches it on each side, and a label on each
 * peak: its cytoband, and its genes when it holds one or two named genes.
 */
/** A q-value to three significant digits, as R's formatC() writes it. */
function qText(q: number): string {
  return String(Number(q.toPrecision(3))).replace(/e([+-])(\d)$/, "e$10$2");
}

export function lamlGistic(g: LamlGistic): Plot<GenomeOptions> {
  const s = g.scores;
  const cut = -Math.log10(GISTIC_Q);
  const value = s.gscore.map((v, i) => (s.type[i] === "Del" ? -v : v));
  const highlight = s.nlq.map((v) => (v > cut ? 1 : 0));
  let amp = Number.POSITIVE_INFINITY;
  let del = Number.POSITIVE_INFINITY;
  s.nlq.forEach((v, i) => {
    if (!(v > cut)) return;
    if (s.type[i] === "Del") del = Math.min(del, s.gscore[i] as number);
    else amp = Math.min(amp, s.gscore[i] as number);
  });
  const refLines = [];
  if (Number.isFinite(amp)) refLines.push({ y: amp, label: `q = ${GISTIC_Q}` });
  if (Number.isFinite(del))
    refLines.push({ y: -del, label: `q = ${GISTIC_Q}` });
  // The tooltip names the direction and gives the G-score as the file
  // has it, positive for both, with the q-value of the region.
  const label = s.type.map((t) => (t === "Del" ? "deletion" : "amplification"));
  const detail = s.nlq.map((v) =>
    Number.isFinite(v) ? `q-value: ${qText(10 ** -v)}` : "",
  );
  const p = g.peaks;
  const labelChrom: string[] = [];
  const labelPos: number[] = [];
  const labelText: string[] = [];
  const labelValue: number[] = [];
  p.type.forEach((type, k) => {
    // The highest region of the peak's type inside its wide peak.
    let best = -1;
    s.type.forEach((t, i) => {
      if (t !== type || s.chrom[i] !== p.chrom[k]) return;
      if ((s.end[i] as number) < (p.start[k] as number)) return;
      if ((s.start[i] as number) > (p.end[k] as number)) return;
      if (best < 0 || (s.gscore[i] as number) > (s.gscore[best] as number)) {
        best = i;
      }
    });
    if (best < 0) return;
    const named = (p.genes[k] ?? []).filter((x) => !x.includes("|"));
    const genes = named.length <= 2 ? ` ${named.join(", ")}` : "";
    labelChrom.push(p.chrom[k] as string);
    labelPos.push(((s.start[best] as number) + (s.end[best] as number)) / 2);
    labelText.push(`${p.cytoband[k]}${genes}`.trim());
    labelValue.push(value[best] as number);
  });
  const amps = p.type.filter((x) => x === "Amp").length;
  return {
    data: {
      columns: {
        chrom: s.chrom,
        start: s.start,
        end: s.end,
        value,
        highlight,
        label,
        tipValue: s.gscore,
        detail,
      },
      meta: { labelChrom, labelPos, labelText, labelValue },
    },
    options: {
      kind: "bars",
      assembly: "hg19",
      gainLabel: "amplification",
      lossLabel: "deletion",
      fadedLabel: `q \u2265 ${GISTIC_Q}`,
      refLines,
      xLabel: "chromosome",
      yLabel: "G-score",
      title: "GISTIC peaks of copy number change in AML",
      subtitle: `TCGA LAML, G-scores of ${count(s.type.length)} regions on ${g.genome}, ${amps} amplification and ${p.type.length - amps} deletion peaks`,
    },
  };
}

// ---------------------------------------------------------------------------
// Visium, Micro-C and the genome viewer
// ---------------------------------------------------------------------------

/**
 * The spots of the mouse brain section over its H&E image, coloured by
 * region, or by the expression of one of `v.genes` when `gene` names one.
 */
export function brainSpots(v: Visium, gene?: string): Plot<SpatialOptions> {
  const image = new URL("data/visium-hne.jpg", document.baseURI).href;
  const meta = {
    image,
    imgWidth: v.image.width,
    imgHeight: v.image.height,
    spotDiameter: v.spotDiameter,
  };
  const spots = `${count(v.x.length)} spots`;
  const values = gene ? v.genes[gene] : undefined;
  if (gene && values) {
    return {
      data: { columns: { x: v.x, y: v.y, color: values }, meta },
      options: {
        title: `${gene} expression in the mouse brain`,
        subtitle: `10x Visium H&E section, ${spots}, log-normalised expression`,
      },
    };
  }
  return {
    data: {
      columns: {
        x: v.x,
        y: v.y,
        color: v.region.map((k) => v.regions[k] as string),
      },
      meta: { ...meta, levels: v.regions },
    },
    options: {
      title: "Brain regions over the tissue image",
      subtitle: `10x Visium H&E section of a mouse brain, ${spots}`,
    },
  };
}

/**
 * The balanced Micro-C contacts of the region. With `split` above 1, each
 * bin is cut into `split` bins that share its contacts evenly, for the
 * scale test.
 */
export function contactMap(h: Hic, split = 1): Plot<HicOptions> {
  const { region, counts } = h;
  const n = region.n;
  const w = region.weight.map((x) => (x === null ? Number.NaN : x));
  const m = n * split;
  const values = new Float32Array(m * m);
  const share = 1 / (split * split);
  let k = 0;
  for (let i = 0; i < n; i += 1) {
    for (let j = i; j < n; j += 1) {
      const v = (counts[k] as number) * (w[i] as number) * (w[j] as number);
      k += 1;
      for (let a = 0; a < split; a += 1) {
        for (let b = 0; b < split; b += 1) {
          const r = i * split + a;
          const c = j * split + b;
          values[r * m + c] = v * share;
          values[c * m + r] = v * share;
        }
      }
    }
  }
  const mb = (bp: number) => `${(bp / 1e6).toFixed(2)} Mb`;
  const end = region.start + n * region.binSize;
  const bin = region.binSize / split;
  return {
    data: {
      columns: { values },
      meta: { n: m, binSize: bin, start: region.start, chrom: region.chrom },
    },
    options: {
      transform: "log",
      colormap: "ltc",
      title:
        split > 1
          ? `Scale test: ${count(m)} bins of Micro-C contacts`
          : "Micro-C contacts in human fibroblasts",
      subtitle:
        split > 1
          ? `The HFF map with each ${(bin * split) / 1000} kb bin cut into ${split}`
          : `HFF cells, ${region.chrom} ${mb(region.start)} to ${mb(end)}, balanced, ${region.binSize / 1000} kb bins`,
    },
  };
}

/**
 * The genome viewer at MYC on hg38, with the CTCF ChIP-seq signal of HFF
 * cells from ENCODE. igv.js loads the genome, its RefSeq genes and the
 * bigWig over the network; nothing of it is in docs/data.
 */
export const igvMyc: Partial<IgvOptions> = {
  config: {
    genome: "hg38",
    locus: "chr8:127,690,000-127,770,000",
    tracks: [
      {
        name: "CTCF ChIP-seq (HFF)",
        // The ENCODE file in its public bucket: the download link of the
        // ENCODE portal answers igv.js's first request with HTTP 405.
        url: "https://encode-public.s3.amazonaws.com/2016/12/14/7ad4fa53-bac4-43f0-8e58-67a91f2701b4/ENCFF761RHS.bigWig",
        format: "bigwig",
        type: "wig",
        height: 100,
      },
    ],
  },
  title: "CTCF binding around MYC",
  subtitle: "hg38, CTCF ChIP-seq fold change in HFF cells (ENCODE ENCFF761RHS)",
};

// ---------------------------------------------------------------------------
// TCGA LAML mutation spectrum
// ---------------------------------------------------------------------------

/** The bars of one group: its SNVs in the 96 contexts. */
function spectrumData(s: Sbs, set: SbsSet) {
  return { columns: { value: set.counts, group: s.group, label: s.label } };
}

/** The SNVs of one group of TCGA LAML in the 96 contexts. */
export function lamlSpectrum(
  s: Sbs,
  name = "All patients",
): Plot<ProfileOptions> {
  const set = s.sets.find((x) => x.name === name) ?? s.sets[0];
  if (!set) throw new Error("sbs.json has no groups");
  const who = set.name === "All patients" ? "" : `FAB ${set.name}, `;
  return {
    data: spectrumData(s, set),
    options: {
      yLabel: "SNVs",
      title: "Mutation spectrum of acute myeloid leukaemia",
      subtitle: `TCGA LAML, ${who}${count(set.snvs)} SNVs in ${set.patients} patients, 96 contexts on ${s.genome}`,
    },
  };
}

/**
 * The spectra of the `subtypes` FAB subtypes with the most SNVs, after the
 * whole cohort unless `cohort` is off, as shares, one panel each: the
 * parts of a stack. Only the top panel has the class banner, and only the
 * bottom one the context labels, or none with `contextLabels` off, as in
 * a small card.
 */
export function lamlSpectra(
  s: Sbs,
  { subtypes = 3, cohort = true, contextLabels = true } = {},
): {
  panels: Plot<ProfileOptions>[];
  sizes: number[];
  title: string;
  subtitle: string;
} {
  const [all, ...fab] = s.sets;
  if (!all) throw new Error("sbs.json has no groups");
  const top = [...fab].sort((a, b) => b.snvs - a.snvs).slice(0, subtypes);
  const sets = cohort ? [all, ...top] : top;
  const last = sets.length - 1;
  return {
    panels: sets.map((set, i) => ({
      data: spectrumData(s, set),
      options: {
        asFraction: true,
        yLabel: "% of SNVs",
        showHeader: i === 0,
        showBarLabels: contextLabels && i === last,
        subtitle: `${set === all ? "All patients" : `FAB ${set.name}`}: ${count(set.snvs)} SNVs in ${set.patients} patients`,
      },
    })),
    // The top panel holds the banner, and the bottom one the labels, which
    // take more room. The stack titles sit outside these shares.
    sizes: sets.map((_, i) =>
      contextLabels && i === last ? 1.5 : i === 0 ? 1.25 : 1,
    ),
    title: "Mutation spectra of acute myeloid leukaemia",
    subtitle: `TCGA LAML by FAB subtype, 96 contexts on ${s.genome}`,
  };
}

/**
 * The genes of the driver mutations of each AML1 clone, in the order of
 * the variants, from the cluster and the driver columns of the variants;
 * null for a clone with none.
 */
export function aml1Drivers(a: Aml1Clones): (string | null)[] {
  const genes = new Map<string, string[]>();
  a.variants.cluster.forEach((cluster, k) => {
    if (!a.variants.driver[k]) return;
    const list = genes.get(cluster) ?? [];
    list.push(a.variants.gene[k] as string);
    genes.set(cluster, list);
  });
  return a.clones.id.map((id) => genes.get(id)?.join(", ") ?? null);
}

/**
 * The clones of AML1 in its primary tumour and its relapse, as clonevol
 * infers them, each with the genes of its driver mutations.
 */
export function aml1Fishplot(a: Aml1Clones): Plot<FishplotOptions> {
  return {
    data: {
      columns: {
        clone: a.clones.id,
        parent: a.clones.parent.map((p) => p ?? ""),
        fraction: a.clones.fraction.flat(),
        color: a.clones.color,
        // An empty text is none, as the parent of the founding clone.
        annotation: aml1Drivers(a).map((g) => g ?? ""),
      },
      meta: { times: a.sampleNames },
    },
    options: {
      timeLabel: "sample",
      title: "Clonal evolution of a relapsed leukaemia",
      subtitle: `AML1, acute myeloid leukaemia (Ding et al. 2012): ${a.clones.id.length} clones from clonevol`,
    },
  };
}

// ---------------------------------------------------------------------------
// Scale tests: the real data sampled again, with jitter
// ---------------------------------------------------------------------------

/** A seeded standard normal draw (Box-Muller). */
function normals(seed: number): () => number {
  const r = seededRandom(seed);
  return () =>
    Math.sqrt(-2 * Math.log(Math.max(r(), 1e-12))) *
    Math.cos(2 * Math.PI * r());
}

/** `n` genes drawn from the airway result, each moved a little. */
export function volcanoScale(a: Airway, n = 200_000): Plot<VolcanoOptions> {
  const v = a.volcano;
  const r = seededRandom(31);
  const g = normals(32);
  const m = v.gene.length;
  const x = new Float32Array(n);
  const y = new Float32Array(n);
  const label: string[] = new Array(n);
  for (let i = 0; i < n; i += 1) {
    const j = Math.floor(r() * m);
    // A few pixels of jitter each way, so the copies of a gene read as one
    // small cloud and not as a streak.
    x[i] = (v.lfc[j] as number) + 0.04 * g();
    y[i] = Math.max(0, (v.nlp[j] as number) + 0.4 * g());
    label[i] = `${v.gene[j]}.${i + 1}`;
  }
  return {
    data: { columns: { x, y, label } },
    options: {
      labelTopN: 8,
      xLabel: "log2 fold change, treated vs untreated",
      yLabel: "-log10 adjusted p-value",
      title: `Scale test: ${count(n)} genes`,
      subtitle: "Drawn from the airway result with jitter",
    },
  };
}

/**
 * `n` cells drawn from the PBMC 3k UMAP with jitter, each with the cell
 * type of its source cell, or with its expression of `gene` when given.
 */
export function cellsScale(
  p: Pbmc,
  n = 150_000,
  gene?: string,
): Plot<EmbeddingOptions> {
  const r = seededRandom(41);
  const g = normals(43);
  const m = p.barcodes.length;
  const values = gene ? p.markerValues[gene] : undefined;
  const x = new Float32Array(n);
  const y = new Float32Array(n);
  const level = new Float32Array(n);
  const type: string[] = new Array(n);
  for (let i = 0; i < n; i += 1) {
    const j = Math.floor(r() * m);
    x[i] = (p.umap[2 * j] as number) + 0.18 * g();
    y[i] = (p.umap[2 * j + 1] as number) + 0.18 * g();
    type[i] = p.types[p.type[j] as number] as string;
    if (values) level[i] = Math.max(0, (values[j] as number) + 0.1 * g());
  }
  const title = `Scale test: ${count(n)} cells`;
  const subtitle = "Drawn from the PBMC 3k UMAP with jitter";
  if (gene && values) {
    return {
      data: { columns: { x, y, color: level } },
      options: {
        colorMode: "continuous",
        title,
        subtitle: `${subtitle}, coloured by ${gene} expression`,
      },
    };
  }
  return {
    data: { columns: { x, y, color: type } },
    options: { colorMode: "categorical", categories: p.types, title, subtitle },
  };
}

/**
 * The correlation of `n` cells with each other over the panel genes, with
 * the cells in cell type order: an `n` x `n` matrix of real values.
 */
export function cellCorrelation(
  p: Pbmc,
  panel: Float32Array,
  n = 1000,
): Plot<HeatmapOptions> {
  const genes = p.panel.length;
  const order = cellOrder(p);
  const cells = Array.from(
    { length: n },
    (_, i) => order[Math.floor((i * order.length) / n)] as number,
  );
  // Each gene as a z-score over the chosen cells, then each cell centred
  // and scaled to length 1, so a dot product is a Pearson correlation.
  const z = new Float64Array(n * genes);
  for (let g = 0; g < genes; g += 1) {
    let s = 0;
    let s2 = 0;
    for (const c of cells) {
      const v = panel[c * genes + g] as number;
      s += v;
      s2 += v * v;
    }
    const mean = s / n;
    const sd = Math.sqrt(Math.max(s2 / n - mean * mean, 1e-12));
    cells.forEach((c, i) => {
      z[i * genes + g] = ((panel[c * genes + g] as number) - mean) / sd;
    });
  }
  for (let i = 0; i < n; i += 1) {
    let s = 0;
    for (let g = 0; g < genes; g += 1) s += z[i * genes + g] as number;
    const mean = s / genes;
    let ss = 0;
    for (let g = 0; g < genes; g += 1) {
      const d = (z[i * genes + g] as number) - mean;
      z[i * genes + g] = d;
      ss += d * d;
    }
    const norm = Math.sqrt(ss) || 1;
    for (let g = 0; g < genes; g += 1) {
      z[i * genes + g] = (z[i * genes + g] as number) / norm;
    }
  }
  const values = new Float32Array(n * n);
  for (let i = 0; i < n; i += 1) {
    for (let j = i; j < n; j += 1) {
      let d = 0;
      for (let g = 0; g < genes; g += 1) {
        d += (z[i * genes + g] as number) * (z[j * genes + g] as number);
      }
      values[i * n + j] = d;
      values[j * n + i] = d;
    }
  }
  const labels = cells.map((c) => p.barcodes[c] as string);
  return {
    data: {
      columns: { values },
      meta: { nrows: n, ncols: n, rowLabels: labels, colLabels: labels },
    },
    options: {
      colormap: "rdbu",
      vmin: -1,
      vmax: 1,
      legendTitle: "correlation",
      title: `Scale test: ${count(n)} x ${count(n)} cells`,
      subtitle: `PBMC 3k, correlation of cells over ${genes} marker genes, in cell type order`,
    },
  };
}

/**
 * `copies` copies of the PBMC 3k neighbour graph, woven together: each edge
 * of each copy goes to the same neighbour in a copy picked at random. Every
 * edge still joins two cells that are neighbours in the real data. The
 * graph has no coordinates, so the network lays it out.
 */
export function cellGraphScale(p: Pbmc, copies = 2): Plot<NetworkOptions> {
  const r = seededRandom(51);
  const m = p.barcodes.length;
  const n = m * copies;
  const id: string[] = new Array(n);
  const group: string[] = new Array(n);
  for (let c = 0; c < copies; c += 1) {
    for (let j = 0; j < m; j += 1) {
      id[c * m + j] = `${p.barcodes[j]} copy ${c + 1}`;
      group[c * m + j] = p.types[p.type[j] as number] as string;
    }
  }
  const source: string[] = [];
  const target: string[] = [];
  const edges = p.edges.source.length;
  for (let c = 0; c < copies; c += 1) {
    for (let e = 0; e < edges; e += 1) {
      const to = Math.floor(r() * copies);
      source.push(id[c * m + (p.edges.source[e] as number)] as string);
      target.push(id[to * m + (p.edges.target[e] as number)] as string);
    }
  }
  return {
    data: {
      columns: { id, source, target },
      meta: { nodeGroup: group, nodeGroupLevels: p.types },
    },
    options: {
      iterations: 150,
      labelThreshold: 100,
      title: `Scale test: ${count(n)} cells, ${count(source.length)} edges`,
      subtitle: `${copies} copies of the PBMC 3k neighbour graph, joined at random between copies, laid out here`,
    },
  };
}

/**
 * `n` patients drawn from TCGA LAML, each with the mutations of its source
 * patient, over all 60 genes in the file, sorted again by their pattern.
 */
export function cohortScale(l: Laml, n = 1200): Plot<OncoplotOptions> {
  const o = l.onco;
  const r = seededRandom(61);
  const genes = o.genes.length;
  const m = o.samples.length;
  const from = Array.from({ length: n }, () => Math.floor(r() * m));
  // Sort by the pattern, top gene first: altered before unaltered.
  const order = from
    .map((j, i) => ({ j, i }))
    .sort((a, b) => {
      for (let g = 0; g < genes; g += 1) {
        const d =
          Number((o.codes[g * m + b.j] as number) > 0) -
          Number((o.codes[g * m + a.j] as number) > 0);
        if (d !== 0) return d;
      }
      return a.i - b.i;
    });
  const codes = new Int16Array(genes * n);
  const freq = new Float32Array(genes);
  for (let g = 0; g < genes; g += 1) {
    let hit = 0;
    order.forEach(({ j }, s) => {
      const c = o.codes[g * m + j] as number;
      codes[g * n + s] = c;
      if (c > 0) hit += 1;
    });
    freq[g] = (100 * hit) / n;
  }
  return {
    data: {
      columns: { codes, tmb: order.map(({ j }) => o.tmb[j] as number), freq },
      meta: {
        nrows: genes,
        ncols: n,
        genes: o.genes,
        samples: order.map(({ j, i }) => `${o.samples[j]}.${i + 1}`),
        classes: o.classes.map(className),
        annotations: [
          {
            name: "FAB subtype",
            levels: o.fabLevels,
            codes: order.map(({ j }) => o.fab[j] as number),
          },
        ],
      },
    },
    options: {
      xLabel: "patients",
      title: `Scale test: ${genes} genes by ${count(n)} patients`,
      subtitle:
        "Patients drawn from TCGA LAML, each with the mutations of its source",
    },
  };
}

/**
 * `n` clones at `t` time points, built from the clones of AML1. Each clone
 * after the founding one takes a parent among the clones before it, comes
 * in a time point or more after its parent, and takes a share of its
 * parent that moves the way the share of one AML1 clone moves from the
 * primary tumour to the relapse, with jitter, over a stretch of time
 * points. Where the children of a clone would hold more than 90% of it,
 * they are scaled down to fit. Each clone carries the driver genes of the
 * AML1 clone whose share it takes, and the founding clone those of the
 * AML1 founding clone.
 */
export function fishplotScale(
  a: Aml1Clones,
  n = 60,
  t = 40,
): Plot<FishplotOptions> {
  const { id, parent: parents, fraction } = a.clones;
  const drivers = aml1Drivers(a);
  // The share of its parent each AML1 clone holds in each sample, and the
  // driver genes of that clone.
  const shares: [number, number][] = [];
  const shareNotes: string[] = [];
  parents.forEach((p, i) => {
    const q = p === null ? -1 : id.indexOf(p);
    if (q < 0) return;
    const f = fraction[i] as number[];
    const g = fraction[q] as number[];
    const of = (k: number) =>
      (g[k] as number) > 0 ? (f[k] as number) / (g[k] as number) : 0;
    shares.push([of(0), of(1)]);
    shareNotes.push(drivers[i] ?? "");
  });
  const notes: string[] = Array.from({ length: n }, () => "");
  notes[0] = drivers[parents.indexOf(null)] ?? "";
  const r = seededRandom(83);
  const z = normals(89);
  const jitter = (s: number) => Math.min(1, Math.max(0, s + 0.08 * z()));
  const parent = new Int32Array(n).fill(-1);
  const birth = new Int32Array(n);
  const share = Array.from({ length: n }, () => new Float64Array(t));
  (share[0] as Float64Array).fill(1);
  for (let k = 1; k < n; k += 1) {
    // A parent that came in early enough to leave room for a child.
    let p = 0;
    for (let tries = 0; tries < 20; tries += 1) {
      const q = Math.floor(r() * k);
      if ((birth[q] as number) < t - 3) {
        p = q;
        break;
      }
    }
    parent[k] = p;
    const from = birth[p] as number;
    const b = Math.min(t - 2, from + 1 + Math.floor(r() * (t - from) * 0.5));
    birth[k] = b;
    const pick = Math.floor(r() * shares.length);
    const [s0, s1] = shares[pick] as [number, number];
    notes[k] = shareNotes[pick] ?? "";
    const start = jitter(s0);
    const end = jitter(s1);
    const stretch = 2 + Math.floor(r() * 12);
    const own = share[k] as Float64Array;
    for (let j = b; j < t; j += 1) {
      const u = Math.min(1, (j - b) / stretch);
      own[j] = start + (end - start) * u;
    }
  }
  // Fractions from the founding clone down: each child's share of its
  // parent, the children of a clone held to 90% of it.
  const f = Array.from({ length: n }, () => new Float64Array(t));
  (f[0] as Float64Array).fill(100);
  const children: number[][] = Array.from({ length: n }, () => []);
  for (let k = 1; k < n; k += 1) children[parent[k] as number]?.push(k);
  for (let p = 0; p < n; p += 1) {
    const kids = children[p] as number[];
    for (let j = 0; j < t; j += 1) {
      const room = 0.9 * ((f[p] as Float64Array)[j] as number);
      let sum = 0;
      for (const c of kids) {
        const v = (share[c] as Float64Array)[j] as number;
        (f[c] as Float64Array)[j] = v * ((f[p] as Float64Array)[j] as number);
        sum += (f[c] as Float64Array)[j] as number;
      }
      if (sum > room && sum > 0) {
        for (const c of kids) {
          (f[c] as Float64Array)[j] =
            (((f[c] as Float64Array)[j] as number) * room) / sum;
        }
      }
    }
  }
  const clones = Array.from({ length: n }, (_, k) => String(k + 1));
  return {
    data: {
      columns: {
        clone: clones,
        parent: Array.from(parent, (p) => (p < 0 ? "" : (clones[p] as string))),
        // Rounded down to three decimals, so the children still fit.
        fraction: f.flatMap((row) =>
          Array.from(row, (v) => Math.floor(v * 1000) / 1000),
        ),
        annotation: notes,
      },
      meta: { times: Array.from({ length: t }, (_, j) => String(j + 1)) },
    },
    options: {
      timeLabel: "time point",
      title: `Scale test: ${n} clones at ${t} time points`,
      subtitle:
        "Each clone takes the share of its parent that an AML1 clone takes from primary to relapse, with jitter",
    },
  };
}

/**
 * `n` variants drawn from the TCGA LAML variants of one gene, in proportion
 * to their counts. About half move along the protein by a few dozen
 * residues and are named by their new position only, as their amino acids
 * are not known; the others keep their residue and their label.
 */
export function lollipopScale(
  l: Laml,
  n = 3000,
  gene = "DNMT3A",
): Plot<LollipopOptions> {
  const base = lamlLollipop(l, gene);
  const g = l.lollipops.find((x) => x.gene === gene) ?? l.lollipops[0];
  if (!g) throw new Error("laml.json has no lollipops");
  const r = seededRandom(71);
  const z = normals(73);
  const total = g.count.reduce((s, c) => s + c, 0);
  const rows = new Map<
    string,
    { p: number; cls: string; label: string; count: number }
  >();
  for (let i = 0; i < n; i += 1) {
    // The variant whose count range holds a uniform draw.
    let u = r() * total;
    let j = 0;
    while (j < g.count.length - 1 && u >= (g.count[j] as number)) {
      u -= g.count[j] as number;
      j += 1;
    }
    const cls = className(g.class[j] as string);
    let p = g.position[j] as number;
    let label = g.label[j] as string;
    // A move that would leave the protein is dropped.
    const q = Math.round(p + 30 * z());
    if (r() < 0.5 && q >= 1 && q <= g.length) {
      p = q;
      label = `p.${p}`;
    }
    const key = `${label} ${cls}`;
    const row = rows.get(key);
    if (row) row.count += 1;
    else rows.set(key, { p, cls, label, count: 1 });
  }
  const list = [...rows.values()];
  return {
    data: {
      columns: {
        position: list.map((x) => x.p),
        count: list.map((x) => x.count),
        class: list.map((x) => x.cls),
        label: list.map((x) => x.label),
      },
      meta: base.data.meta,
    },
    options: {
      title: `Scale test: ${count(n)} variants along ${g.gene}`,
      subtitle: `Drawn from the ${total} TCGA LAML variants of ${g.gene}, about half of them moved along the protein`,
    },
  };
}

/**
 * The STRING network of every airway gene at adjusted p < 0.05 with a
 * partner, from the bulk links file, laid out here, with the 20 genes of
 * the most partners named. The genes and edges are the real ones.
 */
export function stringScale(s: StringScale): Plot<NetworkOptions> {
  const g = stringGraph(s.genes, (i) => s.lfc[i] as number, s.edges, 1000, 20);
  return {
    data: g.data,
    options: {
      colormap: "rdbu",
      vmax: 3,
      legendTitle: "log2 fold change",
      selectLabels: g.hubs,
      sizeKey: g.sizeKey,
      iterations: 150,
      title: `Scale test: STRING network of ${count(g.nodes)} genes, ${count(s.edges.a.length)} edges`,
      subtitle: `airway genes at adjusted p < ${s.padj} with a STRING ${s.version} partner at score \u2265 ${s.requiredScore / 1000}, from the bulk links file`,
    },
  };
}

/**
 * `n` segments of patients drawn from the TCGA LAML cohort again and
 * again, each patient whole, with its breakpoints moved by about 1 Mb and
 * its segment means by about 0.05.
 */
export function segmentsScale(c: LamlCn, n = 500_000): Plot<GenomeOptions> {
  const k = c.cohort;
  const r = seededRandom(81);
  const z = normals(83);
  // The rows of each patient, in the order of the file.
  const rows = k.samples.map(() => [] as number[]);
  k.sample.forEach((s, i) => {
    rows[s]?.push(i);
  });
  const chrom: string[] = new Array(n);
  const start = new Float64Array(n);
  const end = new Float64Array(n);
  const value = new Float32Array(n);
  const label: string[] = new Array(n);
  let i = 0;
  let copy = 0;
  while (i < n) {
    const s = Math.floor(r() * k.samples.length);
    copy += 1;
    const name = `${k.samples[s]}.${copy}`;
    for (const j of rows[s] ?? []) {
      if (i >= n) break;
      const a = k.start[j] as number;
      const b = k.end[j] as number;
      const a2 = Math.max(1, Math.round(a + 1e6 * z()));
      const b2 = Math.max(a2 + 1000, Math.round(b + 1e6 * z()));
      chrom[i] = k.chrom[j] as string;
      start[i] = a2;
      end[i] = b2;
      value[i] = (k.value[j] as number) + 0.05 * z();
      label[i] = name;
      i += 1;
    }
  }
  return {
    data: { columns: { chrom, start, end, value, label } },
    options: {
      assembly: "hg19",
      segmentWidth: 2,
      xLabel: "chromosome",
      yLabel: "segment mean",
      title: `Scale test: ${count(n)} copy number segments`,
      subtitle: `Patients drawn from the ${k.samples.length} of TCGA LAML, breakpoints and means moved a little`,
    },
  };
}

// ---------------------------------------------------------------------------
// TCGA LAML variants on the karyotype, and the copy number of the cohort
// ---------------------------------------------------------------------------

/** docs/data/laml-variants.json, written by scripts/demo-data/make_laml_variants.py. */
export interface LamlVariants {
  genome: string;
  genes: string[];
  classes: string[];
  samples: string[];
  /** The index of each variant's gene, class and patient in the lists above. */
  gene: number[];
  class: number[];
  sample: number[];
  chrom: string[];
  pos: number[];
  /** The protein change, such as "p.W288fs"; empty for none. */
  change: string[];
}

/** The variant classes of a MAF as the legends write them, in legend order. */
export const VARIANT_CLASS_NAMES: Record<string, string> = {
  Missense_Mutation: "missense",
  Nonsense_Mutation: "nonsense",
  Frame_Shift_Del: "frameshift deletion",
  Frame_Shift_Ins: "frameshift insertion",
  In_Frame_Del: "in-frame deletion",
  In_Frame_Ins: "in-frame insertion",
  Splice_Site: "splice site",
  Silent: "silent",
  Intron: "intron",
  RNA: "RNA",
  IGR: "intergenic",
  "5'Flank": "5' flank",
};

/** The class of variant `i` as the legend writes it. */
function variantClass(v: LamlVariants, i: number): string {
  const c = v.classes[v.class[i] as number] as string;
  return VARIANT_CLASS_NAMES[c] ?? c;
}

/** The classes of the variants `rows`, in legend order. */
function variantClasses(v: LamlVariants, rows: readonly number[]): string[] {
  const seen = new Set(rows.map((i) => variantClass(v, i)));
  return Object.values(VARIANT_CLASS_NAMES).filter((c) => seen.has(c));
}

/** The gene and the protein change of variant `i`, such as "NPM1 p.W288fs". */
function variantLabel(v: LamlVariants, i: number): string {
  const gene = v.genes[v.gene[i] as number] as string;
  const change = v.change[i] ?? "";
  return change ? `${gene} ${change}` : gene;
}

/** The variants and the copy number segments of one patient. */
export function lamlKaryotype(
  v: LamlVariants,
  c: LamlCn,
): Plot<KaryotypeOptions> {
  const s = c.sample;
  const k = v.samples.indexOf(s.name);
  const rows = v.sample.flatMap((x, i) => (x === k ? [i] : []));
  return {
    data: {
      columns: {
        chrom: rows.map((i) => v.chrom[i] as string),
        start: rows.map((i) => v.pos[i] as number),
        label: rows.map((i) => variantLabel(v, i)),
        group: rows.map((i) => variantClass(v, i)),
      },
      meta: {
        groups: variantClasses(v, rows),
        segChrom: s.chrom,
        segStart: s.start,
        segEnd: s.end,
        segValue: s.value,
      },
    },
    options: {
      assembly: "hg19",
      valueLabel: "log2 copy number ratio",
      colorLimit: 1,
      legendTitle: "variant",
      title: `Variants and copy number of ${s.name}`,
      subtitle: `TCGA LAML on ${c.genome}: ${rows.length} somatic variants by class, ${count(s.chrom.length)} CBS segments`,
    },
  };
}

/** Every variant of the cohort, by class, with the number per Mb. */
export function lamlCohortKaryotype(v: LamlVariants): Plot<KaryotypeOptions> {
  const rows = v.chrom.map((_, i) => i);
  return {
    data: {
      columns: {
        chrom: v.chrom,
        start: v.pos,
        label: rows.map((i) => variantLabel(v, i)),
        group: rows.map((i) => variantClass(v, i)),
      },
      meta: { groups: variantClasses(v, rows) },
    },
    options: {
      assembly: "hg19",
      layout: "stacked",
      density: true,
      legendTitle: "variant",
      title: "Somatic variants of an AML cohort",
      subtitle: `TCGA LAML on ${v.genome}: ${count(rows.length)} variants of ${v.samples.length} patients by class, and their number per Mb`,
    },
  };
}

/** The copy number of every patient of the cohort, one row each. */
export function lamlCnHeatmap(c: LamlCn): Plot<GenomeOptions> {
  const k = c.cohort;
  const name = k.sample.map((i) => k.samples[i] as string);
  return {
    data: {
      columns: {
        chrom: k.chrom,
        start: k.start,
        end: k.end,
        value: k.value,
        label: name,
        group: name,
      },
      meta: { groups: k.samples },
    },
    options: {
      kind: "matrix",
      assembly: "hg19",
      legendTitle: "segment mean",
      yLabel: `${k.samples.length} patients`,
      title: "Copy number of an AML cohort",
      subtitle: `TCGA LAML on ${c.genome}: ${count(k.chrom.length)} CBS segments, one row per patient`,
    },
  };
}

/**
 * `n` variants drawn from the TCGA LAML cohort again and again, each moved
 * by about 1 Mb, with their classes.
 */
export function karyotypeScale(
  v: LamlVariants,
  n = 100_000,
): Plot<KaryotypeOptions> {
  const r = seededRandom(91);
  const z = normals(93);
  const chrom: string[] = new Array(n);
  const start = new Float64Array(n);
  const group: string[] = new Array(n);
  for (let i = 0; i < n; i += 1) {
    const j = Math.floor(r() * v.chrom.length);
    chrom[i] = v.chrom[j] as string;
    start[i] = Math.max(1, Math.round((v.pos[j] as number) + 1e6 * z()));
    group[i] = variantClass(v, j);
  }
  return {
    data: {
      columns: { chrom, start, group },
      meta: {
        groups: variantClasses(
          v,
          v.chrom.map((_, i) => i),
        ),
      },
    },
    options: {
      assembly: "hg19",
      density: true,
      legendTitle: "variant",
      title: `Scale test: ${count(n)} variants on a karyotype`,
      subtitle: `Variants drawn from the ${count(v.chrom.length)} of TCGA LAML, each moved by about 1 Mb`,
    },
  };
}

/**
 * `samples` patients drawn from the TCGA LAML cohort again and again, each
 * whole, with its breakpoints moved by about 1 Mb and its segment means by
 * about 0.05, one row each.
 */
export function cnHeatmapScale(c: LamlCn, samples = 2000): Plot<GenomeOptions> {
  const k = c.cohort;
  const r = seededRandom(95);
  const z = normals(97);
  const rows = k.samples.map(() => [] as number[]);
  k.sample.forEach((s, i) => {
    rows[s]?.push(i);
  });
  const chrom: string[] = [];
  const start: number[] = [];
  const end: number[] = [];
  const value: number[] = [];
  const group: string[] = [];
  const names: string[] = [];
  for (let p = 0; p < samples; p += 1) {
    const s = Math.floor(r() * k.samples.length);
    const name = `${k.samples[s]}.${p + 1}`;
    names.push(name);
    for (const j of rows[s] ?? []) {
      const a = Math.max(1, Math.round((k.start[j] as number) + 1e6 * z()));
      const b = Math.max(
        a + 1000,
        Math.round((k.end[j] as number) + 1e6 * z()),
      );
      chrom.push(k.chrom[j] as string);
      start.push(a);
      end.push(b);
      value.push((k.value[j] as number) + 0.05 * z());
      group.push(name);
    }
  }
  return {
    data: {
      columns: {
        chrom,
        start: Float64Array.from(start),
        end: Float64Array.from(end),
        value: Float32Array.from(value),
        label: group,
        group,
      },
      meta: { groups: names },
    },
    options: {
      kind: "matrix",
      assembly: "hg19",
      legendTitle: "segment mean",
      yLabel: `${count(samples)} patients`,
      title: `Scale test: copy number of ${count(samples)} patients`,
      subtitle: `Patients drawn from the ${k.samples.length} of TCGA LAML, breakpoints and means moved a little, ${count(chrom.length)} segments`,
    },
  };
}
