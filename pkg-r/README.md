# plotomics <img src="man/figures/logo.svg" align="right" height="139" alt="" />

<!-- badges: start -->
[![Lifecycle: stable](https://img.shields.io/badge/lifecycle-stable-brightgreen.svg)](https://lifecycle.r-lib.org/articles/stages.html#stable)
[![CRAN status](https://www.r-pkg.org/badges/version/plotomics)](https://CRAN.R-project.org/package=plotomics)
[![CRAN downloads](https://cranlogs.r-pkg.org/badges/grand-total/plotomics)](https://CRAN.R-project.org/package=plotomics)
[![r-universe](https://samuelbharti.r-universe.dev/badges/plotomics)](https://samuelbharti.r-universe.dev/plotomics)
[![R-CMD-check](https://github.com/samuelbharti/plotomics/actions/workflows/ci.yml/badge.svg)](https://github.com/samuelbharti/plotomics/actions/workflows/ci.yml)
[![DOI](https://img.shields.io/badge/DOI-10.5281%2Fzenodo.21926306-1682D4)](https://doi.org/10.5281/zenodo.21926306)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://github.com/samuelbharti/plotomics/blob/main/LICENSE)
<!-- badges: end -->

plotomics brings twenty-four interactive bioinformatics plots to R through
[htmlwidgets](https://www.htmlwidgets.org). A shared JavaScript core draws
them. The plots that hold the most data are GPU-accelerated: volcano plots,
embeddings, expression heatmaps, Hi-C maps, networks, and Manhattan and
rainfall plots draw through WebGL, and the others draw on canvas. Every widget renders in the
RStudio Viewer, R Markdown, Quarto and Shiny, and each has a matching
`*Output()` / `render*()` pair for Shiny apps.

The Python and JavaScript packages run on the same core, so a widget looks and
behaves the same wherever it ships.

## Installation

``` r
install.packages("plotomics")
```

For the development version, install from r-universe or GitHub:

``` r
install.packages("plotomics", repos = "https://samuelbharti.r-universe.dev")

# install.packages("pak")
pak::pak("samuelbharti/plotomics/pkg-r")
```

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
widget works in the RStudio Viewer, R Markdown, Quarto, Shiny or a plain web
page.

plotomics is deliberately not a general plotting library, and for a small,
static figure, better tools already exist. The
[motivation page](https://github.com/samuelbharti/plotomics/blob/main/docs/motivation.md)
lists the goals and non-goals, compares plotomics with ComplexHeatmap,
maftools, survminer, Seurat and scanpy, and says when to use one of those
instead.

## Quick start

``` r
library(plotomics)

# Differential expression
volcano(data.frame(
  x     = res$log2FoldChange,
  y     = -log10(res$padj),
  label = rownames(res)
))

# A single-cell embedding: a factor pins the legend order and keeps
# unused levels, the way drop = FALSE does in ggplot2
embedding(data.frame(
  x     = umap[, 1],
  y     = umap[, 2],
  color = factor(cell_type)
))

# Kaplan-Meier, straight from a survfit object
km(survival::survfit(survival::Surv(time, status) ~ sex,
                     data = survival::lung))
```

## Components

| Area | Functions |
| --- | --- |
| Expression and abundance | `volcano()`, `bioheatmap()`, `clustermap()`, `dotplot()`, `violin()` |
| Single-cell and spatial | `embedding()`, `spatial()` |
| Cohort and variant | `oncoplot()`, `lollipop()`, `km()`, `bioprofile()`, `fishplot()` |
| Sets, hierarchies, networks | `upset()`, `treemap()`, `network()` |
| Whole genome | `copy_number()`, `copy_number_heatmap()`, `gistic()`, `manhattan()`, `rainfall()`, `karyotype()` |
| Genome and chromatin | `hic()`, `igv()` |
| Stacked plots | `stack_plots()`, `track()` |

Six helpers prepare the data: `oncoplot_memo_sort()` gives the conventional
oncoplot column order, `upset_intersections()` computes exclusive set
intersections, `violin_density()` computes the densities in R,
`gistic_peaks()` reads the peaks of a GISTIC run for the labels of
`gistic()`, `manhattan_thin()` keeps the variants of a GWAS that change the
picture of `manhattan()`, and `kataegis()` finds the kataegis foci that
`rainfall()` marks.

Two functions do not have the obvious name, so that attaching the package
masks nothing in base or the recommended packages. The heatmap is
`bioheatmap()`, not `heatmap()`, and the profile is `bioprofile()`, not
`profile()`. Both also have `*_plotomics()` aliases (`heatmap_plotomics()`,
`profile_plotomics()`).

## Zoom

`volcano()`, `embedding()`, `network()`, `bioheatmap()` and `hic()` zoom with
the mouse wheel and pan by drag. Zooming out stops at the view of all the data
and zooming in at 1/10,000 of it. Once the view moves, a **Reset view** button
shows in the top right corner of the plot, and a double-click also brings the
whole plot back. `bounded_view = FALSE` turns the limits off on the volcano,
embedding and network.

`copy_number()`, `copy_number_heatmap()`, `gistic()`, `manhattan()` and
`rainfall()` zoom and pan along the genome axis only, from the whole genome
down to 10 kb. A double-click on a chromosome fills the plot with it, and a
second double-click shows the whole genome again.

## Stacking

`stack_plots()` puts plots in one widget, lined up on a shared axis: one
under the other on the x axis, or side by side on the y axis with
`direction = "horizontal"`. A zoom in one plot moves the others, the stack
draws one legend, and the export holds the whole figure. `bioheatmap()`,
`clustermap()`, `hic()`, `lollipop()`, `track()` and another `stack_plots()`
can go in a stack. `track()` draws the bars, line or area that sit over or
beside the other plots, such as library size over the columns of a heatmap
or coverage over a Hi-C map.

``` r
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

## Shiny

Every widget has a Shiny pair. The network and embedding widgets also send
selections back to the server:

``` r
library(shiny)

ui <- fluidPage(networkOutput("net"))

server <- function(input, output) {
  output$net <- renderNetwork(network(nodes, edges))
  # clicking a node sets input$net_selected
  observeEvent(input$net_selected, print(input$net_selected))
}
```

## Built for large data

The plots draw on WebGL or a canvas and make no page element per point, so
several hundred thousand points stay interactive.

## Documentation

- [Reference](https://www.samuelbharti.com/plotomics/r/reference/) for every function
- [Changelog](https://www.samuelbharti.com/plotomics/r/news/)
- [Project overview](https://www.samuelbharti.com/plotomics/): why the package
  exists, the Python and JavaScript packages, and when an established package
  such as `ComplexHeatmap` or `survminer` is the better choice

## License

MIT. See [LICENSE](https://github.com/samuelbharti/plotomics/blob/main/LICENSE).
