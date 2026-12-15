# plotomics (development version)

## New features

* `copy_number()` draws copy number segments along the whole genome, for one
  sample or a cohort, coloured by value or by sample. `gistic()` draws the
  G-scores of a GISTIC run, amplifications above the axis and deletions below
  it, with a label on each peak; `gistic_peaks()` reads the peaks and their
  genes from the files GISTIC writes. Both plots share one genome axis, for
  hg38, hg19 or the chromosome sizes of another genome, that zooms down to
  10 kb. `genomeOutput()` and `renderGenome()` are their Shiny bindings.
* `manhattan()` draws the p-values of a GWAS along the genome, with lines
  at p = 5e-8 and 1e-5 and the rsID of the lead variant of each locus, and
  `manhattan_thin()` keeps the variants of a GWAS that change the picture.
  `rainfall()` draws each SNV of one tumour at its distance to the SNV
  before it, on a log axis, coloured by its substitution class, and marks
  the kataegis foci that `kataegis()` finds. Both draw their points with
  WebGL.
* `karyotype()` draws the chromosomes as ideograms with their Giemsa bands,
  with the variants and the copy number segments of a sample beside them
  and a strip of the number of variants per Mb. `karyotypeOutput()` and
  `renderKaryotype()` are its Shiny bindings. `copy_number_heatmap()` draws
  the segments of a cohort on the genome axis as a heatmap, one row per
  sample.
* A new article, "Plots along the whole genome", on the website.

## Changes

* Chart text takes its size from `theme$fontSize`. At the default of 12,
  labels are 11 px, axis and legend titles 13 px and plot titles 14 px; text
  was fixed at 7 to 13 px, mostly 9 px. Layouts measure their labels, end long
  ones with an ellipsis, and thin or shrink dense ones, so text stays inside
  the widget.
* Past 8 categories the default palette changes from Okabe-Ito to scanpy's
  20-colour cluster palette, so the 9th group no longer takes the colour of the
  1st. `km()`, `lollipop()`, `oncoplot()`, `bioprofile()` and `violin()` now
  take their colours from `theme$categorical`.
* Each plot has its own default height, the one its `*Output()` function uses:
  `clustermap()`, `dotplot()`, `oncoplot()`, `spatial()` and `violin()` 560 px,
  `km()` and `upset()` 520, `lollipop()` 440, `bioprofile()` 380 and the
  others 480. `clustermap()` and `clustermapOutput()` rise to 560 px, and the
  clustermap colour bar moves to the right of the heatmap.
* `clustermap(linkage = "ward")` is `ward.D2` (Ward's method on squared
  distances); it was `ward.D`, so Ward dendrograms change. It warns when Ward
  is used with the correlation metric.
* `oncoplot()` matches annotation values to samples by name. Unnamed values
  are read in the order of `samples`, and stop with an error when `samples` is
  not given. Genes rank by the number of samples altered, and a gene and
  sample altered in two or more ways show one "Multi-hit" cell, as maftools
  does.
* `network()` colours the nodes by a numeric `value` column on a colour bar,
  with `colormap`, `vmin`, `vmax`, `vcenter` and `legend_title`, or by a
  `color` column of their own colours. `select_labels` names nodes whose
  labels show at every zoom, clear of each other. `network()` takes part in
  `link_plots()`, with `link_group` and `link_key`.
* `network(size_by = )` names a numeric node column that sets the size of
  each node, its area growing linearly with the value between the two radii
  of `size_range`, with a key of the sizes titled by `size_title`.
* A "Gene networks" article: the STRING network of the airway genes that
  respond to dexamethasone, its communities from igraph, the network linked
  to the volcano, and a co-expression network of PBMC marker genes. igraph
  is in Suggests.
* `fishplot()` draws the clones of a tumour across time points as nested
  shapes, with a clone tree and a legend, and `fishplotOutput()` and
  `renderFishplot()` put it in a Shiny app. Each clone is as tall as its
  cell fraction and sits inside its parent. `fishplot()` stops with an
  error that names the time point and the clone when the children of a
  clone add up to more than it. `annotations` gives each clone a short text,
  such as the genes of its driver mutations, shown in the tree and the
  tooltip.
* A "Clonal evolution" article: the clones of AML1, a relapsed acute
  myeloid leukaemia, from clonevol, in a fish plot, with a scatter of the
  variant allele frequencies of the primary tumour and the relapse.

## Bug fixes

* `NA`, `NaN` and `Inf` reach the browser as `null`, and every plot now shows
  them as missing (a grey cell, an open ring, an "NA" legend key, or no mark)
  where they were drawn as 0, took the low end of a colour scale, or blanked
  the widget.
* One-element vectors reach the browser as arrays, so a one-row data frame or a
  single class no longer breaks `oncoplot()`, `volcano()`, `lollipop()`,
  `bioheatmap()`, `hic()`, `upset()` and `network()`. An argument left out on a
  re-render goes back to its default.
* `hic()` draws its map in every browser; it was blank.
* `volcano()`: a p-value of 0 is drawn at the top of the plot, rows with a
  missing coordinate are left out, and labels no longer overlap.
* `volcano()` and `network()`: a label asked for by name with no free place
  keeps clear of the other labels when it can, by covering another point or
  crossing a leader line; it was drawn over them.
* `network()`: negative weights no longer stop the layout, and edge widths
  scale to 1.7 to 6 px.
* `treemap()` draws without a value column, sums leaves only, and names its
  groups.
* `km()`: strata whose rows are interleaved, the risk-table order with
  `groups`, the confidence band below the axis, and curves that stop before
  their last censored subject.
* The `oncoplot()` and `lollipop()` legends wrap, and `lollipop()` variants at
  one residue stack on one stem, with labels kept clear of the heads.
* `dotplot()` and `violin()` handle missing values, and each violin row has a
  value axis (`show_value_axis`).
* `bioheatmap()` draws matrices larger than the GPU texture limit and thins
  crowded labels.
* `clustermap()` clusters around missing cells and clusters again only when
  the data or a clustering argument changes.
* `embedding()` and `spatial()`: the colour type, the category order
  ("cluster 2" before "cluster 10") and lasso selections across re-renders.
* The `bioprofile()`, `upset()` and `lollipop()` axes put ticks on round values
  with exact labels, and long `upset()` set names fit their column.

# plotomics 0.1.0

First release.

Fifteen GPU- and canvas-accelerated visualization widgets, built on a shared
JavaScript core and exposed to R through `htmlwidgets`. Every widget renders in
the RStudio Viewer, R Markdown, Quarto and Shiny, and every one ships a matching
`*Output()` / `render*()` pair for classic Shiny apps.

## Expression and abundance

* `volcano()` -- differential expression, effect size against significance.
* `bioheatmap()` (alias `heatmap_plotomics()`) -- large sample-by-gene matrices.
  Named to avoid masking `stats::heatmap()`.
* `clustermap()` -- expression matrix with row and column dendrograms.
* `dotplot()` -- marker genes by group, dot area for the fraction expressing and
  colour for the level.
* `violin()` -- one row per feature, one violin per group. `violin_density()`
  computes the densities in R.

## Single-cell and spatial

* `embedding()` -- UMAP, t-SNE and PCA scatter at several hundred thousand
  points. A factor `color` column pins the legend order and keeps unused levels,
  the way `drop = FALSE` does in ggplot2.
* `spatial()` -- measurements at their slide coordinates over the histology
  image, with image and spots sharing one fit so they cannot drift apart on
  resize.

## Cohort and variant genomics

* `oncoplot()` -- the cohort alteration landscape, with mutation-burden and
  per-gene frequency barplots and clinical annotation strips.
  `oncoplot_memo_sort()` produces the conventional column order.
* `lollipop()` -- variants along a protein over its domain architecture.
* `km()` -- Kaplan-Meier curves with censoring ticks, confidence bands and a
  number-at-risk table. Accepts a `survival::survfit` object directly.
* `bioprofile()` -- grouped categorical profile, built for the 96-context
  mutational signature layout.

## Sets, hierarchies and networks

* `upset()` -- set intersections for the many-set case.
  `upset_intersections()` computes exclusive intersections, so columns sum to the
  union rather than double-counting.
* `treemap()` -- hierarchical gene-set and pathway composition.
* `network()` -- large biological networks, with directed edges, per-edge colour
  and node-click selection that pushes the clicked id to
  `input$<outputId>_selected` in Shiny.

## Genome and chromatin

* `hic()` -- Hi-C contact matrices with level-of-detail tiling.
