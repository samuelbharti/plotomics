# plotomics

<!-- badges: start -->
[![Lifecycle: stable](https://img.shields.io/badge/lifecycle-stable-brightgreen.svg)](https://lifecycle.r-lib.org/articles/stages.html#stable)
[![CRAN status](https://www.r-pkg.org/badges/version/plotomics)](https://CRAN.R-project.org/package=plotomics)
[![CRAN downloads](https://cranlogs.r-pkg.org/badges/grand-total/plotomics)](https://CRAN.R-project.org/package=plotomics)
[![r-universe](https://samuelbharti.r-universe.dev/badges/plotomics)](https://samuelbharti.r-universe.dev/plotomics)
[![npm](https://img.shields.io/npm/v/plotomics)](https://www.npmjs.com/package/plotomics)
[![PyPI](https://img.shields.io/pypi/v/plotomics)](https://pypi.org/project/plotomics/)
[![DOI](https://img.shields.io/badge/DOI-10.5281%2Fzenodo.21926306-1682D4)](https://doi.org/10.5281/zenodo.21926306)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://github.com/samuelbharti/plotomics/blob/main/LICENSE)
<!-- badges: end -->

<img src="assets/logo.png" align="right" width="150" alt="plotomics" />

> **[Plotomics Live](https://posit-plotomics-live.share.connect.posit.cloud/)** is a live gallery of 26 biological
> visualizations, most of them drawn with plotomics and shown next to the same
> plot made with ggplot2. The app is built with
> [shinyreact](https://github.com/posit-dev/shinyreact) ([source](https://github.com/samuelbharti/plotomics-live)).

plotomics draws interactive bioinformatics figures (volcano plots, heatmaps,
single-cell embeddings, oncoprints, genome-wide plots and more) in JavaScript,
R and Python. One TypeScript core draws every figure, and thin wrappers bring
it to R (via [htmlwidgets](https://www.htmlwidgets.org/)) and Python (via
[anywidget](https://anywidget.dev/)).

The plots that hold the most data are GPU-accelerated: volcano plots,
embeddings, expression heatmaps, Hi-C maps, networks, and Manhattan and
rainfall plots draw through WebGL, and the others draw on canvas. R and Python
send large numeric data to the browser as binary. On a desktop with an NVIDIA
GeForce RTX 4060 Ti, once the data is in the browser, an embedding of
1,000,000 cells draws in 747 ms and pans at 2.4 ms a frame, and a Manhattan
plot of all 12,781,522 variants of a GWAS draws in 1.11 s. Every figure exports to SVG and PNG.

## Installation

R, from CRAN:

```r
install.packages("plotomics")
```

Python, from PyPI:

```bash
pip install plotomics
```

JavaScript, from npm:

```sh
npm install plotomics
```

See [pkg-r/README.md](pkg-r/README.md), [pkg-py/README.md](pkg-py/README.md) and
[pkg-js/README.md](pkg-js/README.md) for the full quick start in each language.

## Motivation

I kept running into the same problem: the high-throughput data I work with had
few interactive plots. I build apps and tools around omics data and present
it, and in each of them I want to hover over a gene, zoom into a cluster or
select a group of cells. A 500,000-cell embedding or a 20,000-gene volcano
plot is common work today, but most interactive plotting tools were built for
a few thousand marks. Past that count, rendering slows down until hovering
and zooming lag.

A second problem had nothing to do with interactivity. My work runs on both R and
Python, so the same figure gets built twice, once in each language, and the
two copies drift. I draw a heatmap in R and a different one in a Python
notebook, and I cannot say which one is correct without reading both.

So I wrote each component once, in TypeScript, and wrapped it thinly for both
languages. Every component renders on the GPU or a canvas, and R and Python
send large data as binary. Each plot exports to SVG and PNG. And the same
object works in a Jupyter notebook, a Shiny app, the RStudio Viewer, Quarto or
a plain web page.

plotomics is deliberately not a general plotting library, and for a small,
static figure, better tools already exist.
[docs/motivation.md](docs/motivation.md) lists the goals and non-goals,
compares plotomics with ComplexHeatmap, maftools, survminer, Seurat and
scanpy, and says when to use one of those instead.

## Components

plotomics has twenty components, and each one ships in all three
languages. Each language names them its own way: the R constructor is
snake_case (`oncoplot()`), the Python class is PascalCase (`Oncoplot`) and the
JS factory is `createOncoplot`.

The figure column gives the name a paper uses for the figure, and the engine
column names the library that draws it. The scale column gives the size of the
data that the scale tests of the dev harness draw, sampled again with jitter
from public data sets. It is a tested size, not an upper limit.

| Component | Figure it produces | Engine | Scale exercised |
|---|---|---|---|
| Volcano plot (reference) | Volcano: log2 fold change vs. −log10 p, threshold guides, top-N labels | `regl-scatterplot` (WebGL point sprites), `d3-scale` | 200k points |
| Expression heatmap | Sample × gene matrix, optional row z-score | `regl` (WebGL, matrix as a float texture sampled in a shader) | 1000 × 1000 = 1M cells |
| Clustered heatmap | Clustered heatmap with dendrograms, the `seaborn.clustermap` / Morpheus layout | canvas 2-D `ImageData`, one pixel per cell then scaled; nearest-neighbour chain clustering; SVG dendrograms | 49 × 2,638 |
| Marker gene dot plot | Dot plot, the `scanpy sc.pl.dotplot` / Seurat `DotPlot()` figure | canvas 2-D + SVG | features × groups |
| Stacked violin | Stacked violin panel, `scanpy sc.pl.stacked_violin` / Seurat `VlnPlot()` | canvas 2-D + SVG; densities estimated upstream | scales with the density grid, not cells |
| Embedding | UMAP, t-SNE and PCA score plots, with lasso selection | `regl-scatterplot` (WebGL point sprites), `d3-scale` | 150k harness, 1M in the drawing benchmark |
| Spatial tissue map | Visium-style spot map over the H&E section | canvas 2-D, one arc per spot, shared image/spot fit | ~4k spots (Visium scale, **not** Xenium) |
| Oncoplot (OncoPrint) | OncoPrint: gene × sample alteration classes with burden and frequency margins, the `maftools` / cBioPortal figure | canvas 2-D grid + SVG labels | 60 × 1,200 = 72k cells |
| Protein domain lollipop | Lollipop, also called a mutation needle plot, over Pfam/InterPro domains | canvas 2-D + SVG | hundreds to thousands of variants |
| Kaplan-Meier curve | KM survival curves, censoring ticks, CI bands, number-at-risk table | canvas 2-D + SVG; fit from `survival` / `lifelines` | a handful of strata |
| Categorical profile | SBS96 mutational signature profile, six substitution-class blocks | canvas 2-D + SVG | 96 contexts, up to a few thousand bins |
| Fish plot | Fish plot of clonal evolution: the clones of a tumour across time points as nested shapes, with the clone tree | canvas 2-D + SVG | 60 clones × 40 time points |
| UpSet plot | UpSet: intersection bars over a membership matrix | canvas 2-D + SVG; exclusive intersections computed in R or Python | dozens of sets |
| Gene treemap | Treemap of gene sets and pathway composition | canvas 2-D + `d3-hierarchy` (squarified layout) | 60k leaves |
| Network graph | Force-directed PPI, co-expression and regulatory graphs | `sigma` v3 (WebGL) + `graphology` + `graphology-layout-forceatlas2` | 5k nodes |
| Genome-wide plot | Copy number segments, alone or as a heatmap with one row per sample, GISTIC G-scores, GWAS p-values (Manhattan plot) and the distances between the mutations of a tumour (rainfall plot) along every chromosome, with labelled peaks; zooms from the whole genome down to 10 kb | canvas 2-D, one mark per pixel column past one mark per pixel; the heatmap as an `ImageData` of one pixel per row and column; points on `regl` (WebGL); + SVG axes and labels | 500k segments, 1M points, 2,000 samples |
| Karyotype | Chromosome ideograms with their Giemsa bands, and beside them variant ticks coloured by class, copy number segments and the number of variants per Mb | canvas 2-D, the ticks of one pixel in one colour drawn once, + SVG names, axes and legends | 100k variants |
| Hi-C contact matrix | Hi-C / Micro-C contact maps | `regl` (WebGL) with a level-of-detail pyramid, no tile server | 1024 × 1024 ≈ 1M bins |
| Signal track | Bars, a line or an area along the columns of a matrix or a genome range: library size, a score per gene, read coverage | canvas 2-D, one minimum and maximum per pixel column, + SVG axes | 1M points, 5,000 bars |
| Genome viewer (igv.js) | Track browser: BAM, BigWig, VCF, BED, refGene | `igv.js`, streams and tiles internally | whole genome, server-streamed |

`clustermap` and `heatmap` look alike and are built differently: the first is
a scaled 2-D canvas, the second a WebGL texture. No component makes one DOM
node per data point.

Three components ship data helpers that run the statistics in the wrapper,
outside the renderer, where you can see them: `oncoplot_memo_sort()`,
`upset_intersections()` and `violin_density()` in R, and
`plotomics.oncoplot.memo_sort()`, `upset_intersections()` and
`violin_density()` in Python. `gistic_peaks()`, in R and Python, reads the
peaks of a GISTIC run for the labels of the GISTIC plot, and
`manhattan_thin()` keeps the variants of a GWAS that change the picture of
a Manhattan plot. `kataegis()` finds the kataegis foci of a tumour, which
the rainfall plot marks.

### Worked example: a 1M-cell Xenium run

Cell centroids from a 1M-cell Xenium run go through `embedding`. Points become
WebGL sprites drawn from GPU buffers, and the coordinates arrive from Python as a
`Float32Array` buffer: two million float32s is 8 MB of binary handed to the GPU,
against roughly 40 MB of JSON text that would otherwise be parsed first.

That path has no H&E underlay. The component that puts measurements on the
image is `spatial`, which draws one canvas arc per spot and is sized for
Visium-scale slides. No component puts a million single cells on the histology
today.

### Data transfer from R

From R, coordinates like these go as float32 bytes, written as base64 text in
the widget's JSON, and the browser decodes them into the same typed arrays.
Every plot sends its numeric vectors of 1,000 values or more this way, and a
text column with many repeats, such as cluster names, as numbered levels. The
payload is about a quarter of its size as JSON numbers, and R writes it 3 to
19 times faster (the R time is the time to write the payload as htmlwidgets
does):

| Plot | JSON | Binary | R time, JSON | R time, binary |
|---|---|---|---|---|
| embedding, 500,000 points in 40 clusters | 24.5 MB | 6.0 MB | 1.9 s | 0.14 s |
| volcano, 200,000 genes with their names | 10.1 MB | 4.6 MB | 0.47 s | 0.14 s |
| clustermap, 2,000 x 200 | 7.7 MB | 2.1 MB | 0.36 s | 0.03 s |
| clustermap, 5,000 x 300 | 28.8 MB | 8.0 MB | 2.3 s | 0.12 s |
| heatmap, 1,000 x 1,000 | 19.2 MB | 5.3 MB | 1.6 s | 0.09 s |
| Hi-C, 1,024 x 1,024 | 19.0 MB | 5.6 MB | 1.8 s | 0.11 s |

The volcano keeps its gene names as JSON text, so it shrinks less. A column
Python sends as float64 goes as float64 from R too, and so does any column
whose values float32 would change: values below about 1e-38, such as a
p-value of 1e-300, and whole numbers past 16,777,216, such as genomic
positions. A missing value arrives as NaN, which the plots read as they read
the null of JSON. `options(plotomics.binary = FALSE)` sends everything as JSON
text.

### Drawing speed

The benchmark in [pkg-js/bench](pkg-js/bench) draws each GPU plot at scale in
headless Chromium and times it. First draw runs from the call that creates the
plot to the end of the first frame that shows its marks. A pan or zoom frame
is the work of one frame of a scripted drag or wheel zoom, with the wait for
the GPU: the median over the 90 frames of a zoom or the 91 of a drag. Each time is the median of 5 runs, rounded
up:

| Plot | Size | First draw | Pan frame | Zoom frame |
|---|---|---|---|---|
| Volcano plot | 200,000 genes | 131 ms | 2.9 ms | 3.0 ms |
| Embedding | 500,000 cells | 208 ms | 2.5 ms | 2.4 ms |
| Embedding | 1,000,000 cells | 747 ms | 2.4 ms | 2.4 ms |
| Expression heatmap | 1,000 x 1,000 cells | 49 ms | 3.7 ms | 4.8 ms |
| Hi-C map | 1,024 x 1,024 bins | 66 ms | 3.9 ms | 4.1 ms |
| Network, with its layout | 5,276 nodes, 42,406 edges | 2,670 ms | 8.7 ms | 7.6 ms |
| Network, positions given | 5,276 nodes, 42,406 edges | 136 ms | 7.2 ms | 4.9 ms |
| Manhattan plot | 1,000,000 variants, 7 labelled | 145 ms | 11 ms | 9.4 ms |

Measured on 2026-12-15 on an AMD Ryzen 7 7700X (16 threads, 63 GB RAM) with an
NVIDIA GeForce RTX 4060 Ti, on Windows 11 in headless Chromium 159 at
1280 x 1024 px; CPU use over the 5 s before the run was 8.4%. The numbers
depend on the GPU and the browser.

The first draw of the network includes its layout: 150 iterations of
ForceAtlas2 take 2,640 ms. For contrast, two canvas plots: the oncoplot of
1,200 patients x 60 genes draws in 15 ms, and the clustered heatmap of 49
genes x 2,638 cells in 68 ms. The whole type 2 diabetes GWAS, 12,781,522
variants, draws in 1.11 s and pans at 35 ms a frame; that run needs the
summary statistics of the GWAS Catalog, so it sits outside the benchmark
([bench/full-gwas.mjs](pkg-js/bench/full-gwas.mjs)).

To run the benchmark again, from the repository root:

```sh
pnpm --filter plotomics bench
```

[pkg-js/bench/results.md](pkg-js/bench/results.md) has every case, with the
95th percentiles and the frame times of a pointer moving over the plot.

### Compared with general charting libraries

A general charting library covers far more chart types and is more mature,
and several draw a million points with WebGL. What plotomics brings for omics
work:

- The domain figures (an oncoprint with margins, a KM with an aligned risk
  table, an UpSet matrix, an SBS96 profile), each one call with the same
  arguments in R and Python.
- Binary transport from both languages. From Python, numeric columns go as one
  binary buffer through anywidget, and the browser reads it as typed arrays.
  From R, large numeric vectors go as base64 text inside the widget JSON, about
  a quarter of the size of JSON numbers.

[docs/motivation.md](docs/motivation.md) lists the cases where an established
package is the better choice.

## Repository layout

```text
pkg-js/
  src/core/        plotomics/core     instance interface, theme, color, binary transport, export
  src/components/  plotomics/<name>   the headless viz factories
  src/lib/         plotomics          the package entry, and the bindings the entry points share
  src/entries/     the htmlwidgets (UMD) and anywidget entry points
  dev/             the dev harness
pkg-r/          R package (htmlwidgets)
pkg-py/         Python package (anywidget)
docs/           landing page, architecture notes, motivation
examples/       runnable Shiny and shiny-react apps
scripts/        sync built bundles into the wrappers
.github/        CI, docs and release workflows
```

## Usage

### R

```r
library(plotomics)

df <- data.frame(x = rnorm(1e5), y = abs(rnorm(1e5)) * 3, label = paste0("GENE", 1:1e5))
volcano(df, fc_threshold = 1, p_threshold = 0.05)
```

### Python

```python
import numpy as np, pandas as pd
from plotomics import Volcano

n = 200_000
df = pd.DataFrame({"x": np.random.randn(n), "y": np.abs(np.random.randn(n))*3,
                   "label": [f"GENE{i}" for i in range(n)]})
Volcano(df)
```

A large single-cell embedding (UMAP/t-SNE), coloured by cluster, with lasso
selection:

```python
import numpy as np, pandas as pd
from plotomics import Embedding

n = 500_000
k = np.random.randint(0, 8, n)                        # cluster per cell
df = pd.DataFrame({"x": np.random.randn(n) + k*4, "y": np.random.randn(n) + k*4,
                   "color": [f"cluster {i}" for i in k]})
Embedding(df, color_mode="categorical")
```

### JavaScript

```js
import { createVolcano } from "plotomics/volcano";

const chart = createVolcano(document.getElementById("chart"), {
  data: { columns: { x, y, label } },
  options: { fcThreshold: 1, pThreshold: 0.05 },
});
```

### Zoom

The volcano, embedding, network, heatmap and Hi-C plots zoom with the mouse
wheel and pan by drag. Zooming out stops at the view of all the data and
zooming in at 1/10,000 of it. Once the view moves, a **Reset view** button shows
in the top right corner of the plot, and a double-click also brings the whole
plot back. `bounded_view = FALSE` in R, `bounded_view=False` in Python and
`boundedView: false` in JavaScript turn the limits off on the volcano,
embedding and network. In JavaScript, `resetView()` resets the view.

### Titles

Every plot takes a `title`, a `subtitle` and a `caption`, in R, Python and
JavaScript. The title and the subtitle go above the plot and the caption
under it, all at the left edge, and the PNG and SVG exports keep them.

```r
fit <- survival::survfit(survival::Surv(time, status) ~ sex,
                         data = survival::lung)
km(fit, title = "Overall survival", subtitle = "Lung cancer, by sex",
   caption = "Source: survival::lung")
```

### Stacking

`stack_plots()` in R and Python and `createStack()` in JavaScript put plots
in one figure, lined up on a shared axis. A vertical stack, the default, puts
the plots one under the other and lines up their x axes. A horizontal stack
puts them side by side and lines up their y axes. A zoom or a pan in one plot
moves the others, a double-click resets all of them, the stack draws one
legend for all its plots, and the PNG and SVG exports hold the whole figure.
`sizes` gives the share of each plot and `gap` the space between two plots,
in px.

The heatmap, clustermap, Hi-C map, lollipop plot and track can go in a
stack, and so can another stack. The track draws bars, a line or an area.
Over a heatmap it gives a value per column. Beside a heatmap, with
`orientation = "vertical"` in a horizontal stack, it gives a value per row.
Over a Hi-C map it shows coverage in genome coordinates, and over a
clustermap it takes the order of the dendrogram leaves. A track over the
columns and one beside the rows is a horizontal stack inside a vertical one.

```r
m <- matrix(rnorm(40 * 24), 40, 24,
            dimnames = list(paste0("gene", 1:40), paste0("S", 1:24)))
reads <- setNames(runif(24, 20, 40), colnames(m))
stack_plots(
  track(reads, group = rep(c("treated", "control"), each = 12),
        y_label = "reads (M)"),
  bioheatmap(m),
  sizes = c(1, 4)
)
```

```python
import numpy as np
from plotomics import Heatmap, Track, stack_plots

rng = np.random.default_rng(1)
m = rng.normal(size=(40, 24))
reads = rng.uniform(20, 40, 24)
stack_plots(
    Track(reads, group=["treated"] * 12 + ["control"] * 12, y_label="reads (M)"),
    Heatmap(m),
    sizes=[1, 4],
)
```

```js
import { createStack } from "plotomics/core";
import { createHeatmap } from "plotomics/heatmap";
import { createTrack } from "plotomics/track";

const nrows = 40;
const ncols = 24;
const values = Float32Array.from({ length: nrows * ncols }, () => Math.random() * 4 - 2);
const reads = Array.from({ length: ncols }, () => 20 + Math.random() * 20);
const group = reads.map((_, j) => (j < 12 ? "treated" : "control"));

const stack = createStack(document.getElementById("plot"), {
  sizes: [1, 4],
  plots: [
    (el) =>
      createTrack(el, {
        data: { columns: { y: reads, group } },
        options: { yLabel: "reads (M)" },
      }),
    (el) => createHeatmap(el, { data: { columns: { values }, meta: { nrows, ncols } } }),
  ],
});
```

In Shiny, `stackOutput()` and `renderStack()` show a stack. In Python the
stack is an anywidget, as the plots are.

## Examples

The examples folder has three runnable apps, each with its own README:

- [examples/r-shiny](examples/r-shiny) is a gallery app on the classic Shiny
  path, using the `<name>Output()` / `render<Name>()` bindings.
- [examples/py-shiny](examples/py-shiny) is the same gallery in Shiny for
  Python, with the shinywidgets bindings.
- [examples/shiny-react-embedding](examples/shiny-react-embedding) drives the
  headless factory directly from a React frontend, with no htmlwidgets and no
  anywidget in between.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) describes the recipe that every new
component follows. The Volcano plot is the reference implementation, and
[docs/architecture.md](docs/architecture.md) has the architecture details.

## Citation

If plotomics contributed to work you are publishing, please cite it:

> Bharti, S. plotomics: GPU-Accelerated Interactive Bioinformatics Plots. Zenodo.
> [10.5281/zenodo.21926306](https://doi.org/10.5281/zenodo.21926306)

```bibtex
@software{bharti_plotomics,
  author  = {Bharti, Samuel},
  title   = {plotomics: GPU-Accelerated Interactive Bioinformatics Plots},
  year    = {2026},
  publisher = {Zenodo},
  doi     = {10.5281/zenodo.21926306},
  url     = {https://github.com/samuelbharti/plotomics}
}
```

That DOI always resolves to the newest release. Zenodo also mints a DOI for
each version, so to pin the exact release you ran, use the version-specific
DOI from the record. [CITATION.cff](CITATION.cff) carries the same metadata in
machine-readable form, and GitHub's "Cite this repository" button reads it.

## Acknowledgements

Barret Schloerke and Carson Sievert are the thesis advisors for this work.
Posit Software, PBC funded early work on this package and holds copyright
together with the author.

## License

MIT
