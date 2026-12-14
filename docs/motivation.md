# Motivation

## The first problem: size

Omics data outgrew the plotting stack it is usually drawn with.

A single-cell atlas with 500,000 cells is ordinary now. So is a differential
expression table with 20,000 genes, a cohort of 1,000 tumours, or a contact
matrix with millions of bins. Most of these figures are made with plotting
tools that were designed for a few thousand marks, and the tools were
excellent at that. Past it, two things break at once. Rendering gets slow,
because the cost is per datum and the substrate is a display list or a DOM
node. And the figure itself stops being readable well before the data stops
being interesting: 500,000 opaque points at a fixed radius is a silhouette,
not a plot.

The web stack does not fix this by itself. A charting library that emits one
SVG element per datum hits browser limits in the low tens of thousands.
Sending a million floats as JSON is roughly 20 MB of text to parse before
anything is drawn. Getting past those two facts takes a choice of
architecture, not a round of tuning, so it has to be built in from the start
and cannot be added later.

## The second problem: two languages

Bioinformatics labs run on both R and Python. The analysis is in `scanpy`, the
statistics are in a Bioconductor package, the dashboard is Shiny, and the
figures for the paper come from whichever one the person making them knows best.

So the same figure gets implemented twice. Then the two drift. The heatmap in
the notebook clusters with a different linkage than the heatmap in the paper, or
scales rows where the other does not, and nobody can say which is right without
reading both implementations. Nobody sees the divergence, because both figures
look plausible.

Writing a component once and wrapping it for both languages means both
figures are drawn by the same code.

## Goals

1. Each component has one implementation for both languages. It is written
   once, in TypeScript, against a small interface. R and Python are thin
   wrappers that pack a data frame plus options into a payload. They are not
   reimplementations, so the drawing cannot drift.
2. Large data works by construction. The data layer renders on the GPU or a
   canvas, never as per-datum DOM. From Python, numeric columns reach the
   browser as a binary buffer and are read as typed arrays; R sends large
   numeric vectors as base64 bytes, decoded into the same typed arrays. A
   million floats is 4 MB as a
   `Float32Array` buffer against roughly 20 MB as JSON text, and it arrives
   ready to use.
3. The output is ready for publication, not a screenshot. Axes, guides, labels
   and legends are a vector overlay, and components implement `exportSVG` and
   `exportPNG`. The figure you explore is the figure you submit.
4. The components run where you already work. The same object renders in
   Jupyter, JupyterLab, marimo, Colab, VS Code, Shiny for Python, Streamlit,
   the RStudio Viewer, R Markdown, Quarto, classic Shiny, and a plain web page.
5. Components can be built in parallel. Adding one touches almost only new
   files, so component work does not serialise behind a shared registry.

## Non-goals

The non-goals below are deliberate choices. They are also the fastest way to
tell whether plotomics fits.

plotomics does not do statistics. The components draw, and they do not
estimate. The violin takes density values on a grid, not raw expression. The
Kaplan-Meier component takes survival probabilities, confidence bands,
censoring times, at-risk counts and the log-rank p, all precomputed. The
oncoplot renders rows and columns in exactly the order given.

Kernel bandwidth changes what a violin claims, and a
survival fit has options that change the curve. Those decisions belong with the
analysis, in the language where the data lives, where they are visible and
reviewable. Buried in a renderer, they would let two correct renderings of the
same data disagree. Where the precomputation is fiddly, R helpers do it in the
open, and Python has the same helpers: `violin_density()`,
`upset_intersections()` and the oncoplot order (`oncoplot_memo_sort()` in R,
`memo_sort()` in Python).

Nor is plotomics a grammar of graphics. The components are a fixed, opinionated
set, and you cannot compose an arbitrary chart out of them. If your figure is
not on the list, plotomics has nothing to offer, and `ggplot2` or `plotly`
does.

It is not a data browser either, with no session state, no annotation
workflow and no multi-modal linked-view application. You embed its widgets in
something you built.

And it does not replace genome browsers. The igv.js component is a thin
wrapper around igv.js, which already streams and tiles properly. Gosling's own
packages draw Gosling figures: gosling.js, and the `gosling` package on PyPI
from the gosling-lang team.

## Comparison with established packages

For most single figures at ordinary size, the established domain package is the
better tool. It is more mature, more customisable and better documented, and
its defaults encode more accumulated taste.

| Figure | Established tools | Where plotomics differs |
|---|---|---|
| Heatmap, clustered heatmap | `ComplexHeatmap`, `pheatmap`, `seaborn.clustermap` | Those are far more configurable. plotomics matters when the matrix is too large to be a static figure and you want to zoom it. |
| Volcano | `EnhancedVolcano`, plain `ggplot2` | Comparable output at gene-panel size; plotomics stays interactive at 20k+ points and exports vector overlays. |
| Oncoprint | `maftools`, `comut` | `maftools` also does the upstream MAF handling and analysis. plotomics only draws, but draws cohort-scale grids on one canvas. |
| Survival curves | `survival` + `survminer`, `lifelines` | Those fit the model. plotomics draws the curve you fitted, and gives the same curve in R and Python. |
| Set intersections | `UpSetR`, `UpSetPlot` | Similar figure. plotomics computes exclusive intersections in R and Python via `upset_intersections()` so the columns sum to the union. |
| Violin, dot plot | `Seurat`, `scanpy` plotting | Those are integrated with their own object models, which is a real advantage. plotomics takes plain data frames and works from either language. |
| Embeddings | `Seurat`/`scanpy`, `cellxgene`, `Vitessce` | `cellxgene` and `Vitessce` are full browsers with many more features. plotomics is an embeddable widget. |
| Generic interactive charts | `plotly`, `bokeh`, `altair`/Vega | Vastly more general. `plotly.js` reaches similar scatter scale through its `scattergl` trace; the differences are transport and prebuilt domain figures, not raw capability. See below. |
| Genome tracks | `igv.js` | Not a comparison; plotomics wraps it. |
| Hi-C | `HiGlass`, `cooltools` | `HiGlass` is the serious tiled-server solution. plotomics builds a level-of-detail pyramid in the browser and needs no tile server, which is simpler but bounded by memory. |

The claims above follow from the architecture and are not benchmarked. There is
no formal performance comparison against these packages, and this document
gives no specific frame rates.

## Worked example: a 1M-cell Xenium run

People ask about this case in practice, so here is the specific answer, not the
general one.

The cell centroids go through `embedding`, which is built on
`regl-scatterplot`: points become WebGL sprites drawn from GPU buffers, never
one DOM node per cell. The coordinates leave Python as a `Float32Array` through
`pack_columns` and arrive as a typed array, so nothing is parsed on the way in.
For a million cells, the x and y are two million float32s: 8 MB of binary
against roughly 40 MB of equivalent JSON text. Colour by cluster or by a
gene, lasso a region, and read the indices back in Shiny through
`input$<outputId>_selected`.

For calibration: the dev harness drives the embedding at 150,000 points, and the
README example at 500,000. A million is the design target and the transport is
built for it, but the largest figure exercised in this repository is 500k.

That path has no tissue image. The component that puts measurements on the H&E
is `spatial`, and it draws one canvas 2-D arc per spot. That suits a Visium
slide of a few thousand spots, which is what its dev demo uses. It is not a
million-cell renderer, and it does not take Xenium single-cell output today. If
you need both the image underlay and 1M cells, plotomics does not currently have
that component. That is a real gap, and it is better to know it before you plan
a figure around it.

Cohort figures raise a different scale question. An oncoplot at 60 genes by
1,200 samples is 72,000 cells, drawn on a plain 2-D canvas, because the figure
is bounded in one dimension and only grows in the other. Nothing there needs a
shader. What counts is that it does not make 72,000 DOM nodes.

## Compared with plotly

For the scatter, plotly can largely do this, and anyone who knows plotly would
say so within five minutes.

`plotly.js` has a WebGL scatter trace, `scattergl`, that will draw a million
points. The claim that plotly cannot handle a large scatter describes its
*default* `scatter` trace, which emits one SVG node per point and falls over in
the low tens of thousands. That is a footgun, not a ceiling. The differences
that hold are narrower, and less exciting than "it is faster":

1. The data travels differently. plotly's R binding serialises coordinates into
   the figure as JSON numbers. Since plotly.py 6.0, its Python binding encodes
   numpy arrays as base64 text inside the figure JSON. That text is a third
   larger than the binary and far smaller than JSON numbers, but it is still
   text in a JSON document. From Python, plotomics ships numeric columns as one
   binary buffer through anywidget, and the browser reads it as typed arrays.
   The 8 MB against 40 MB above is the comparison with JSON numbers. From R,
   plotomics sends large numeric vectors as base64 text, as plotly.py does:
   500,000 points are 6.0 MB, against 24.5 MB as JSON numbers.
2. The domain figures already exist. `scattergl` gives you a fast scatter. It
   does not give you an oncoprint with burden and frequency margins and memo
   sorting, a Kaplan-Meier with a number-at-risk table aligned to the same time
   grid, an UpSet matrix with exclusive intersections, or an SBS96 profile with
   its six-block banner. Each of those is a serious custom build in plotly and
   one function call here. Those figures, more than raw point throughput, are
   most of the value.
3. One implementation serves both languages. plotly's R and Python APIs are
   separate surfaces, maintained separately, and they drift. Here both wrappers
   pack the same payload for the same renderer, so an R figure and a Python
   figure of the same data are drawn by the same code.
4. The overlay exports as vectors. Axes, guides, legends and labels are SVG and
   come out as SVG, with the data layer rasterised. That is the right split for
   a figure going into a manuscript.

The comparison also runs the other way, and that side counts just as much.
plotly is far more general, much more mature and far better documented, and it
has a vastly larger community. If your figure is not one of the components
here, plotly is the correct answer and plotomics has nothing to offer you.

## When to use something else

- For a static figure at ordinary size for a manuscript, such as a 200-gene
  heatmap or a 3-group survival plot, use `ComplexHeatmap` or `survminer`. They
  are better at it and print better.
- If you need the statistics as well as the picture, use `survival`,
  `lifelines`, `scanpy` or `maftools`. You can still hand the result to
  plotomics afterwards.
- If you need a figure the components do not cover, use a general plotting
  library.
- If you want maximal control over every visual detail, use something else:
  the components expose a fixed option set, not arbitrary layering.
- If you work in only one language and need only static output, the main
  benefit of the architecture does not apply to you.

## Where plotomics fits

- A single-cell atlas of 100k to 1M cells that you want to pan, zoom and
  lasso, coloured by cluster one moment and by a gene the next, with the
  selection coming back to the server.
- A cohort genomics dashboard, where an oncoplot, a lollipop and a Kaplan-Meier
  curve sit in one Shiny app over the same cohort, and clicking through has to
  stay responsive.
- Bulk differential expression over 20,000+ genes, where you want to hover over
  a gene instead of regenerating the plot with more labels.
- Spatial transcriptomics, where the spots have to sit on the H&E image in real
  coordinates, at the same fit, on every screen size.
- A dashboard in two languages: an R team and a Python team ship the same
  figures from one implementation, drawn by the same code in both.

## Further reading

- [architecture.md](architecture.md) for the component interface, the
  transport, the build and sync pipeline, and the per-component rendering
  strategy.
- [../CONTRIBUTING.md](../CONTRIBUTING.md) for the recipe for adding a
  component, including the performance rules that follow from goal 2.
