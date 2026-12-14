# plotomics in classic R Shiny

This gallery app shows the plotomics htmlwidgets on the classic Shiny path,
with the `<name>Output()` / `render<Name>()` bindings. It has one tab per
component, and reactive controls on the server drive each one.

| Tab | Bindings | Reactive controls |
|---|---|---|
| Volcano | `volcanoOutput` / `renderVolcano` | fold-change & p thresholds, top-N labels |
| Embedding | `embeddingOutput` / `renderEmbedding` | categorical vs continuous color, point size, legend |
| Heatmap | `bioheatmapOutput` / `renderBioheatmap` | colormap, row z-score |
| Network | `networkOutput` / `renderNetwork` | layout iterations, label threshold |
| Treemap | `treemapOutput` / `renderTreemap` | tiling, color-by |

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

The app generates each dataset once at startup, with the generators that the
examples of the help pages use, from `pkg-r/man-roxygen/`. The data are
shaped like real omics data: a DESeq2-like test of 20,000 genes, 8,000 cells
in 12 cell types, gene modules over a time course, and a gene network with
hubs. No gene, cell or sample in them is real. The controls change only the
widget options, so every `render*` rebuilds its widget from fixed data (server
to client reactivity). The components this app does not show (`clustermap`,
`dotplot`, `violin`, `spatial`, `oncoplot`, `lollipop`, `km`, `bioprofile`,
`upset`, `hic`, `igv`) follow the same pattern: add a tab and call the
matching `*Output` / `render*` pair. Outside Shiny, every widget also renders
in the RStudio Viewer, R Markdown or Quarto when you call the constructor
directly, for example `volcano(df)`.
