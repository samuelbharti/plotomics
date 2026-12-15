# plotomics in classic R Shiny

This gallery app shows the plotomics htmlwidgets in a classic Shiny app,
with the `<name>Output()` and `render<Name>()` bindings. It has a tab for
each of five plots, and reactive controls on the server drive each one.

| Tab | Bindings | Reactive controls |
|---|---|---|
| Volcano | `volcanoOutput` / `renderVolcano` | fold-change and adjusted p-value thresholds, top-N labels |
| Embedding | `embeddingOutput` / `renderEmbedding` | categorical or continuous colour, drag mode, point size, legend |
| Heatmap | `bioheatmapOutput` / `renderBioheatmap` | colormap, row z-score |
| Network | `networkOutput` / `renderNetwork` | layout iterations, label threshold |
| Treemap | `treemapOutput` / `renderTreemap` | tiling, colour by |

## Run

Build the widget JavaScript and sync it into the R package first (those
bundles are tracked in git and regenerated on demand). From the repository
root:

```bash
# build plotomics and copy bundles into pkg-r (and pkg-py)
pnpm --filter plotomics build && node scripts/sync-assets.mjs
# (equivalently `pnpm dist` where pnpm is on PATH)

Rscript -e "shiny::runApp('examples/r-shiny', port = 8001)"
```

Then open <http://localhost:8001>.

If the package is installed, `app.R` uses `library(plotomics)`. Otherwise it
calls `pkgload::load_all("pkg-r")` from this repository, so local development
needs no install step.

## Data and controls

The app generates each data set once at startup: the differential
expression, the cells and the bulk expression with the generators of the
examples on the help pages, in `pkg-r/man-roxygen/`, and the network with
`generate_network()` in `app.R`. The data are shaped like real omics data: a
DESeq2-like test of 20,000 genes, 8,000 cells in 12 cell types, gene modules
over a time course, and a gene network with hubs. No gene, cell or sample in
them is real. The controls change only the widget options, so every
`render*()` builds its widget again from the same data. The plots this app
does not show (`clustermap`, `dotplot`, `violin`, `spatial`, `oncoplot`,
`lollipop`, `km`, `bioprofile`, `fishplot`, `upset`, `copy_number`,
`copy_number_heatmap`, `gistic`, `manhattan`, `rainfall`, `karyotype`, `hic`
and `igv`) follow the same pattern: add a tab and call the matching
`*Output()` and `render*()` pair. The plots along the genome share
`genomeOutput()` and `renderGenome()`. Outside Shiny, every widget also
renders in the RStudio Viewer, R Markdown or Quarto when you call the
constructor directly, for example `volcano(df)`.
