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

plotomics brings fifteen GPU- and canvas-accelerated bioinformatics widgets to
R through [htmlwidgets](https://www.htmlwidgets.org). A shared JavaScript core
draws them. Every widget renders in the RStudio Viewer, R Markdown, Quarto and
Shiny, and each has a matching `*Output()` / `render*()` pair for Shiny apps.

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
| Cohort and variant | `oncoplot()`, `lollipop()`, `km()`, `bioprofile()` |
| Sets, hierarchies, networks | `upset()`, `treemap()`, `network()` |
| Genome and chromatin | `hic()` |

The Python and JavaScript packages have two more, both genome browsers:
`IGV` and `Gosling` in Python, `createIgv()` and `createGosling()` in
JavaScript. They came out of the R package before the CRAN submission,
because their bundles push the installed size past CRAN's 5 MB limit. Whether
they return is [open](https://github.com/samuelbharti/plotomics/issues/78).

Three helpers prepare the data: `oncoplot_memo_sort()` gives the conventional
oncoplot column order, `upset_intersections()` computes exclusive set
intersections, and `violin_density()` computes the densities in R.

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

The plots draw on WebGL or a canvas, never one page element per point. That
keeps several hundred thousand points interactive, not merely drawable.

## Documentation

- [Reference](https://www.samuelbharti.com/plotomics/r/reference/) for every function
- [Changelog](https://www.samuelbharti.com/plotomics/r/news/)
- [Project overview](https://www.samuelbharti.com/plotomics/): why the package
  exists, the Python and JavaScript packages, and when an established package
  such as `ComplexHeatmap` or `survminer` is the better choice

## License

MIT. See [LICENSE](https://github.com/samuelbharti/plotomics/blob/main/LICENSE).
