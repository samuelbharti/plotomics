# plotomics (development version)

# plotomics 0.3.0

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

## Changes

* `vignette("plotomics")` runs its examples: a volcano plot and a heatmap of
  generated differential expression results, shaped like a DESeq2 test of
  four samples against four, and the survival curves of `survival::lung`.
* Four articles on the package website show single-cell data, differential
  expression results, mutations from a MAF file and Shiny apps on real data.
* Reference examples draw generated data shaped like real data, with a title
  and a subtitle that says the data is generated.
* Each widget copies only its own bundle into a page or a saved widget: a
  `saveWidget()` folder of one `embedding()` is 0.35 MB where it was 3.30 MB.
* `oncoplot_memo_sort(samples = )` sorts the given samples, as Python
  `memo_sort()` does, with the samples that have no alteration in the genes
  last, by name. It returned them unchanged.
* `igv()`, `igvOutput()` and `renderIgv()` are in the package again; CRAN
  0.1.0 left them out for size. `genome = NULL` starts igv.js with no
  reference genome, R colour names in track colours are sent as hex, and
  `config`, `tracks`, `genome` and `locus` are checked.
* `gosling()`, `goslingOutput()` and `renderGosling()` are not in the
  package; the r-universe build of 0.2.0 had them. The Gosling component left
  the Python and JavaScript packages too, because gosling.js holds React
  below 19. For Gosling figures, use gosling.js or the `gosling` package on
  PyPI.
* Chart text takes its size from `theme$fontSize`, now 14 by default. At 14,
  labels are 13 px, axis and legend titles 15 px, plot titles 18 px, subtitles
  14 px, captions 12 px and dense labels such as counts 11 px; any other font
  size scales them all by the same ratio. Text was fixed at 7 to 13 px, mostly
  9 px. Layouts measure their labels, end long ones with an ellipsis, and thin
  or shrink dense ones, so text stays inside the widget.
* The default palette is Paul Tol's bright palette, where it was Okabe-Ito. Up
  to 6 groups take its six hues, and its grey is kept for missing values. Past
  6 groups the plots switch to scanpy's 20-colour cluster palette, past 20 to a
  28-colour set and past 28 to a 100-colour set.
* `km()`, `lollipop()` classes, `oncoplot()`, `bioprofile()` and `violin()`
  take their colours from `theme$categorical`.
* Each plot has its own default height, the one its `*Output()` function uses:
  `clustermap()`, `dotplot()`, `oncoplot()`, `spatial()` and `violin()` 560 px,
  `km()` and `upset()` 520, `lollipop()` 440, `bioprofile()` 380 and the
  others 480. `clustermap()` and `clustermapOutput()` rise to 560 px, and the
  clustermap colour bar moves to the right of the heatmap by default.
* `clustermap()` clusters as `hclust()` does, so a plot made with an earlier
  version can show a different row and column order. When no two merges share
  a height, the merge heights, the leaf order and the `cutree()` groups match
  `hclust()` for average, complete and Ward linkage on Euclidean distances,
  and for average linkage on correlation distances. `linkage = "ward"` is
  `ward.D2` (Ward's method on squared distances); it was `ward.D`, so Ward
  dendrograms change. It warns when Ward is used with the correlation metric.
* `oncoplot()` matches annotation values to samples by name. Unnamed values
  are read in the order of `samples`, and stop with an error when `samples` is
  not given. Genes rank by the number of samples altered, and a gene and
  sample altered in two or more ways show one "Multi-hit" cell, as maftools
  does.
* `theme = list(padding = )` puts room around every plot: one number for all
  four sides, or `top`, `right`, `bottom` and `left`, 10 px by default. Axes,
  labels and legends stay inside it.
* Gridlines sit under the data in every plot. A `theme$grid` of "none" or a
  transparent colour draws no grid.
* Axes and colour bars label round values in one unit per axis (a `hic()` log
  colour bar writes each power of ten in its own unit), and keep fewer labels on
  a short plot so that no two overlap.
* `violin()` caps the widest violin at `violin_aspect` (0.8) times its row
  height, never narrower than four times the label size; `violin_aspect = NULL`
  turns the cap off.
* `bioheatmap()` and `clustermap()` draw z-scores with `rdbu` when `colormap` is
  `NULL`, the new default, and `bioheatmap()` mirrors a lone positive `vmax` or
  negative `vmin` about 0 with a diverging colormap. With more rows or columns
  than pixels both draw the mean of the cells under each pixel, so an outlier
  row no longer vanishes. `bioheatmap()` gains `legend_title`.
* `network()` labels nodes from the starting zoom (`label_threshold = 4`) and
  draws a legend of its node groups, which `show_legend = FALSE` turns off.
* `spatial()` takes its default spot diameter from the spacing of the spots and
  stops on a `spot_diameter` that is not one positive number. By default its
  legend and colour bar sit right of the image.
* `embedding()` puts its legend right of the points by default, and it,
  `treemap()`, `bioheatmap()`, `clustermap()` and `hic()` accept `ltc` and
  `ltcdiv`.
* `lollipop()`: round count ticks with gridlines, a domain palette of its own
  (`theme$categorical` colours the classes only), domain names dark or light by
  their fill and cut with an ellipsis when long, and a tooltip worded by
  `y_label`.
* `bioprofile(as_fraction = TRUE)` stops on negative values, and `as_fraction`
  takes one `TRUE` or `FALSE` only. Values that are not finite are left out of
  the total, the tooltip reads "no value" for an `NA`, where hovering it threw,
  and negative bars go down from a zero line.
* `km()` takes `censor`, a data frame of censoring ticks, as its last argument.
* `oncoplot()` and `lollipop()` break ties by name in code point order, whatever
  the locale, so the colours match Python's.
* `km()` draws its legend above the panel by default, thins time labels and
  risk counts to fit, keeps the risk table ahead of the legend, and labels
  strata without the variable names where it can cut them safely. With
  `y_from_zero = FALSE` the y labels sit on round percentages. A Cox fit with
  several `newdata` rows draws one curve per row, a multi-state fit stops with
  a clear message, and rows with a missing `time` or `surv` are left out with a
  warning.
* `oncoplot()` annotation levels follow factor order, and named colours are
  matched by level. Rows with a missing gene or sample are left out.
* `volcano(label_top_n = Inf)` asks for a label on every up- and down-regulated
  gene; a label with no room is left out.
* `hic()` checks `vmin`, `vmax`, `vmax_percentile`, `bin_size` and `symmetric`.
* `lollipop()` stops with a clear error when `domains` or `ptms` is not a data
  frame.
* Colour bars and axes label round, exact values, the `hic()` colour bar and
  axes and the `violin()` value axis included; very large or very small ranges
  use one exponent form. The `treemap()` key labels its two ends in one format.
  Tooltips stay inside the widget.
* Any theme colour or colour argument may be a CSS variable. R colour names that
  CSS lacks, such as "grey50" or "steelblue4", are sent as hex, so every R
  colour name works; a name CSS knows, such as "green", keeps its CSS colour. A
  colour the browser cannot read leaves out the marks that take it, text in it
  takes the default colour, and the browser console names it.
* `network()` edges take a default colour from the theme when
  `default_edge_color` is `NULL`, the new default, labels never overlap, and
  group colours and the legend follow factor levels.
* The warning about missing or infinite values reads the same in R and Python
  and names the argument. `oncoplot()` warns about a missing `burden`, and
  `spatial()` about missing values in a numeric `color` column.
* `volcano()`, `embedding()` and `network()` stop zooming out at the view that
  fits all the data, keep a pan inside it, and stop zooming in at 1/10,000 of
  its range; `bounded_view = FALSE` turns the limits off. A "Reset view" button
  on these and on `bioheatmap()` and `hic()` brings back the whole plot, as a
  double-click does.
* `oncoplot()` caps its cells at 48 x 32 px, so a cohort of a few samples or
  genes no longer stretches each cell into a large block;
  `max_cell_width` and `max_cell_height` set the caps, and `NULL` or `Inf`
  turns one off.
* Without `class_colors`, `oncoplot()` gives the classes common in MAF files
  and copy-number calls fixed colours, so a class keeps its colour from plot
  to plot. A palette in `theme$categorical` still goes to the classes in
  order.
* The `oncoplot()` burden axis has round ticks from 0 and gridlines, and its
  annotation strips are taller, in stronger colours.
* `inst/COPYRIGHTS` names every JavaScript library the package bundles, with
  its licence, and `DESCRIPTION` lists their authors as copyright holders.
* `volcano()` takes `select_labels`, genes it labels whatever their statistics,
  and sends a click or Shift lasso selection to `input$<id>_selected`.
* `embedding()` and `spatial()` take `vmin`, `vmax`, `vcenter` and
  `high_on_top`. The `spatial()` `image` is optional and takes a local file, and
  `scale_factor` places the spots over it.
* `clustermap()` takes `vmin`, `vmax` and `center`, thins crowded labels, and
  takes an `hclust` object as `row_linkage` or `col_linkage`. It clusters up
  to 3000 rows or columns in the browser, up from 2000, and warns when an axis
  keeps its order. Clustering 1000 rows of 200 values takes about 0.13 s in
  Chromium, where it took about 3 s.
* `hic()` takes `start`, `legend_title` and sparse matrices from the Matrix
  package. Its `log` transform is log10 from the smallest positive value, where
  it was log1p, and `vmin` defaults to `NULL`.
* `dotplot()` takes `size_max`, and warns when every percentage is 1 or less.
* `oncoplot()` has tooltips on the burden and frequency bars and takes
  `show_sample_labels`. Silent, the UTRs, Intron, RNA, IGR and the flanks have
  fixed colours.
* `km()` shows the confidence interval and the number at risk in the tooltip,
  from a new `n_risk` column filled from a `survfit`, and takes `legend_title`.
* `lollipop()` has a tooltip and a legend key for modification sites, and
  `igv()` exports PNG.
* `upset()` takes `show_counts`. `upset_intersections()` keeps the 40 largest
  intersections by default; `max_n = NULL` keeps all.
* `treemap()` takes `root_label` for several rows with no parent, gives shares
  in the tooltip, keeps branch colours in row order, and zooms one level per
  click.
* `violin_density(per_feature_grid = TRUE)` gives each feature its own grid, and
  `bioprofile()` banner blocks have a tooltip.
* Every plot takes `title`, `subtitle` and `caption`: the title at the top left
  in semibold, the subtitle under it in a muted colour, and the caption at the
  bottom left. The PNG and SVG exports keep them.
* `theme = list(categorical = )` can name a built-in palette: `"tol-bright"`
  (the default), `"tol-muted"`, `"okabe-ito"`, `"tableau-10"`,
  `"palette-20"`, `"palette-28"` or `"palette-100"`. `oncoplot()` classes take
  it too.
* `legend_position` puts the legend at the `"right"`, `"top"` or `"bottom"`,
  or leaves it out with `"none"`. `km()` takes it with `"top"` as the default,
  `oncoplot()` and `lollipop()` with `"bottom"`, and `embedding()`,
  `spatial()`, `network()`, `bioheatmap()`, `clustermap()`, `hic()`,
  `dotplot()`, `track()` and `stack_plots()` with `"right"`. `volcano()` takes
  it with `"none"`, and its legend lists the up, down and not significant
  classes.
* `embedding()` and `spatial()` take `legend_position = "data"`, which writes
  the name of each group on the plot, at the median of its points, in place of
  the side legend. Names do not overlap, and groups under 0.2 percent of the
  points get no name.
* Hovering a legend entry fades the other groups in `km()`, `oncoplot()`,
  `lollipop()`, `embedding()`, `spatial()`, `volcano()` and `network()`, and
  so does hovering a `km()`
  curve, a `violin()` group, a point or a spot. A click keeps one group picked
  out until a second click on it or a click on empty space.
* `link_plots()` links `embedding()`, `spatial()`, `volcano()` and
  `bioheatmap()` plots. A selection in one selects the marks with the same keys
  in the others, a hover outlines the same mark, and with `"view"` in
  `channels` a pan or zoom in one embedding moves the others. These four plots
  take `link_group` and `link_key`.
* `spatial()` selects spots with a lasso or a click and sends them to
  `input$<id>_selected`. `bioheatmap()` selects rows by a click on their
  labels, or columns with `link_key = "column"`.
* A selection in `embedding()` or `volcano()` keeps the colours of the selected
  points and fades the others.
* `clustermap()` takes `row_split` and `col_split`, which cut the dendrogram
  into k groups as `cutree()` does or split by one label per row or column,
  and `split_gap`, the gap between two groups.
* `clustermap()` takes `row_annotations` and `col_annotations`, data frames of
  annotation variables drawn as strips of coloured cells, each with a block in
  the legend. `annotation_colors` sets their colours.
* The `clustermap()` legend lists the colour bar, the split groups and the
  annotation levels, and a long list ends with a "+N more" line. A dendrogram
  without a split takes the theme's muted colour.
* `bioheatmap()`, `clustermap()`, `hic()` and `dotplot()` draw the same colour
  bar, upright at the right or flat above or below, and `dotplot()` puts its
  size key next to it.
* `lollipop()` puts the variant labels above the plot by default, joined to
  their stems by leader lines; `label_layout = "beside"` keeps them next to
  their heads.
* `lollipop()` takes `y_scale`: `"linear"` (the default), `"sqrt"` or `"log"`.
* `lollipop()` heads large enough to hold their count show it, rare variants
  have smaller, lighter heads, and domains take solid colours.
* `igv()` takes the look of the plotomics theme, on screen and in both exports,
  and shows "No genome loaded" when no genome is loaded. A reference with no
  cytoband file shows no ideogram, unless the config sets `showIdeogram`.
* `upset_intersections()` takes `max_sets`, which keeps the largest sets and
  counts the intersections over them alone.
* Hovering an `upset()` column or set name fades the rest of the plot. Bars and
  dots are dark grey, where they were near black, and every other set row lies
  on a band.
* `treemap()` tiles are tints of their group colour under header strips in the
  full colour, and a zoom into a group and back moves over a few frames.
* The value axes of `km()`, `upset()`, `violin()`, `bioprofile()`,
  `oncoplot()` and `lollipop()` have an axis line and 4 px ticks pointing out,
  with labels in the muted colour, and the `hic()` axes take the same ticks and
  labels.
* The reset view of `volcano()`, `embedding()`, `bioheatmap()` and `hic()`
  moves back over 200 ms, and at once when the system asks for reduced motion.
* `volcano()` labels sit next to their point, or further out with a leader
  line, with a halo in the background colour. Two labels never overlap and no
  label covers a labelled point; when not all fit, the most significant genes
  keep theirs. `network()` node labels have the same halo.
* `volcano()` points have a thin outline in the background colour up to
  100,000 points, and its axes take the shared ticks and grid colour.
* `embedding()` and `spatial()` draw missing values in the grey the default
  palette keeps for them.
* Large numeric data go to the browser as binary, as in Python. Each numeric
  data column of 1,000 values or more goes as bytes, and a text column with
  many repeats as numbered levels. A 500,000-point `embedding()` is 6.0 MB
  where it was 24.5 MB, and R writes it in 0.14 s where it took 1.9 s.
  `options(plotomics.binary = FALSE)` sends everything as JSON text.
* Numbers sent as binary go as float64 for the columns Python sends as float64
  and for values float32 would change, such as p-values below about 1e-38 and
  whole numbers past 16,777,216. Other numbers go as float32, which keeps about
  7 significant digits.
* `upset_intersections()` takes 80 ms where it took 350 ms for 20,000 genes in
  30 sets, and `treemap()` checks 60,000 rows for cycles in 30 ms where it took
  230 ms.
* `inst/COPYRIGHTS` and `DESCRIPTION` no longer list ml-hclust and the
  libraries it brought in, since `clustermap()` clusters with code of its own.
* `stack_plots()` lines up `track()`, `bioheatmap()`, `clustermap()`, `hic()`
  and `lollipop()` plots, and other stacks, in one widget: one under the other
  on a shared x axis, or side by side with `direction = "horizontal"`. `sizes`
  sets the share of each plot in the room inside the titles and the end
  padding, and `gap` the space between two plots.
  `stackOutput()` and `renderStack()` put a stack in Shiny.
* In a stack, a zoom or a pan in a heatmap, Hi-C map or track moves the other
  plots, a track over a `clustermap()` follows its leaf order, and the stack
  draws one legend and exports as one image.
* `track()` draws values as bars, a line or an area (`type`), with a group
  legend, a tooltip and both exports. Past one point per pixel it draws the
  lowest and highest value of each pixel column, so a line of a million points
  keeps its peaks. `trackOutput()` and `renderTrack()` put it in Shiny.
* `km()` takes `p_label_position`: "top-left", "top-right", "bottom-left" or
  "bottom-right". The default, "auto", puts the p label in the corner that the
  curves, their bands and censor ticks cross least; it sat at the bottom left.
* `embedding()` takes `point_size = NULL` as its default: the point size then
  follows the number of points, 6 px up to 5,000 points and down to 3 px at
  500,000 points and more. Points were 3 px at any count.
* `lollipop()` with a class column and no `class_colors` takes the classes from
  the data, most frequent first, with the colours `oncoplot()` gives them.
* `lollipop()` heads never overlap: a head that would cover another moves
  sideways off its stem, and where heads crowd, all heads get smaller in steps
  down to half size. Domain names too long for their domain go whole in a row
  under the band, the domain fills are light and kept far from the class
  colours, and a head with a quarter of the top count or more grows to hold
  its count.
* Missing cells of `bioheatmap()` and `clustermap()` are #BBBBBB, the shared
  missing grey, in place of #CCCCCC.
* Text is cut only where a plot has no room: a long y title runs on into free
  room, legends and gutters take more of the width before a name is cut,
  `treemap()` group names break onto two lines, and a `clustermap()` label
  gutter grows into the heatmap and its dendrogram first.
* An `igv()` feature track with no `margin` starts its features under the
  track name.
* `upset()` takes `color_by`. `"set"`, the default, gives each set a colour on
  its set-size bar, its filled dots and the bar of its one-set intersection.
  `"degree"` colours each intersection bar by the number of sets it joins, with
  a legend placed by `legend_position`. `"none"` keeps the grey look.
  `set_colors` sets colours by set name and `highlight` colours chosen
  intersections. `bar_color` fills only the marks the mode leaves uncoloured.
* `upset()` set sizes print in full, never in "k" or "M".
* A check on the input gives the same error in R and Python: one sentence
  that names the argument in backticks and ends with a full stop. Code that
  matches the old wording of a message needs the new one.

## Bug fixes

* Printing the plots of `link_plots()` opens the viewer only in an
  interactive session, as a single widget does. From Rscript and in
  `R CMD check` it opened a browser.
* The `igv()` example loads the GRCh38 CTCF track ENCFF734CUT from the
  ENCODE bucket on S3. It linked an hg19 file through a download URL that
  answers 405 to the browser, so the track never drew.
* `stack_plots()` no longer draws a `bioheatmap()`, `hic()` or `track()` of
  1,000 values or more empty: each plot of a stack sends its data as JSON.
* `NA`, `NaN` and `Inf` reach the browser as `null`, or as NaN in data sent as
  binary, and every plot now shows them as missing (a grey cell, an open ring,
  an "NA" legend key, or no mark) where they were drawn as 0, took the low end
  of a colour scale, or blanked the widget.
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
* Every Shiny example in the help runs as written.
* Hover lines up with the plot inside an element with a CSS border, and a widget
  keeps a height set in CSS.
* In Shiny, clicking the empty canvas of a `network()` clears
  `input$<id>_selected`.
* Missing names read "NA" in the `violin()`, `dotplot()`, `upset()`,
  `lollipop()` and `oncoplot()` tooltips.
* A theme background given as a CSS variable paints the plot and its exports;
  `hic()` draws missing bins as background.
* A named palette in `theme$categorical` reaches the plot, and `treemap()`
  checks large trees quickly.
* A `dotplot()` with hundreds of genes draws its dots, and `network()` hover
  stays readable with a `theme$grid` of "none" and on a dark background.
* `hic()` axis labels keep their units at narrow widths.
* The `bioprofile()` tooltip prints small fractions to six significant digits,
  and the `upset()` total moves to its own line when it would run into the top
  tick label.
* `km()` leaves out censor marks with a missing or infinite `time` or `surv`,
  with a warning.
* `hic()` with sparse input stops with a clear message when `i` or `j` is
  missing.
* `volcano()` draws p = 0 genes above the threshold line and keeps the line and
  large points in view, and the `volcano()` and `embedding()` tooltips hide when
  the view moves.
* `violin()` draws with a missing `grid` value, where it stopped with an error.
* After the page changes a CSS variable used in a `volcano()` colour, a resize
  draws the points in the new colour at any view.
* A zoom or pan in `volcano()` or `embedding()` made just as a resize settles
  is kept; the refit after the resize could throw it away.
* `lollipop()` labels stay clear of domains at small sizes, a one-sample
  `oncoplot()` reads "1 sample", `treemap()` tooltips print values in full, and
  a missing `network()` edge colour takes the default colour.
* Tooltips print values in full in `bioheatmap()`, `clustermap()`, `hic()`,
  `dotplot()`, `violin()`, `spatial()`, `embedding()` and `volcano()`, and
  diverging colour maps in `hic()`, `dotplot()`, `embedding()` and `spatial()`
  centre on 0.
* Colours given by name in `km()` `group_colors` and `oncoplot()` and
  `lollipop()` `class_colors` go to the level of that name; they went by
  position.
* `volcano()`, `embedding()`, `spatial()` and `network()` read columns by their
  exact names, with no partial matching. `volcano()`, `embedding()` and
  `network()` keep the zoom when Shiny draws them again with the same data.
* `lollipop()` leaves out a variant with a missing position, `km()` starts each
  curve at 100% at time 0 and drops unused factor levels, and `igv()` stops with
  an error for tracks with no genome and no config.
* `spatial()` draws without an image size, warns about values its `levels` leave
  out, and shows a message when the image fails to load.
* `dotplot()` stops on repeated gene or cluster names and checks `max_radius`.
  `hic()` warns about 1-based triplets. `bioheatmap()` reads a numeric data
  frame.
* `upset()` counts any non-zero membership value, refuses sizes below 0, and
  adds thousands separators to large set sizes. `treemap()` names a broken tree
  on the plot and warns about leaves below 0. A `violin()` group whose values
  are all equal draws a line at its median.
* `upset()` set names stay at 10 px or more with many sets; with 30 sets in a
  520 px widget they were about 6 px.
* `treemap()` labels are dark or white, whichever has more contrast with their
  tile; they were white with a dark halo.
* `oncoplot()` frequency labels have a halo, so a label over a bar stays
  readable.
* `network()` hover stays fast on large graphs: about 1 ms per pointer move at
  5,000 nodes and 20,000 edges, where it took about 58 ms.
* When igv.js cannot start the browser, `igv()` shows the reason.
* A `network()` resize indexes the graph once in place of twice.
* In a short `upset()`, the title of the intersection bars lies flat beside the
  top tick when it does not fit up the side.
* The y titles of `volcano()`, `embedding()`, `hic()`, `km()`, `lollipop()`,
  `bioprofile()` and `track()` move into the free room beside the plot before
  they are cut.

# plotomics 0.1.0

First release.

Fifteen GPU- and canvas-accelerated visualization widgets, built on a shared
JavaScript core and exposed to R through `htmlwidgets`. Every widget renders in
the RStudio Viewer, R Markdown, Quarto and Shiny, and every one ships a matching
`*Output()` / `render*()` pair for classic Shiny apps.

## Expression and abundance

* `volcano()`: differential expression, effect size against significance.
* `bioheatmap()` (alias `heatmap_plotomics()`): large sample-by-gene matrices.
  Named to avoid masking `stats::heatmap()`.
* `clustermap()`: expression matrix with row and column dendrograms.
* `dotplot()`: marker genes by group, dot area for the fraction expressing and
  colour for the level.
* `violin()`: one row per feature, one violin per group. `violin_density()`
  computes the densities in R.

## Single-cell and spatial

* `embedding()`: UMAP, t-SNE and PCA scatter at several hundred thousand
  points. A factor `color` column pins the legend order and keeps unused levels,
  the way `drop = FALSE` does in ggplot2.
* `spatial()`: measurements at their slide coordinates over the histology
  image, with image and spots sharing one fit, so they stay aligned on
  resize.

## Cohort and variant genomics

* `oncoplot()`: the alterations of a cohort, with mutation-burden and
  per-gene frequency barplots and clinical annotation strips.
  `oncoplot_memo_sort()` produces the conventional column order.
* `lollipop()`: variants along a protein over its domain architecture.
* `km()`: Kaplan-Meier curves with censoring ticks, confidence bands and a
  number-at-risk table. Accepts a `survival::survfit` object directly.
* `bioprofile()`: grouped categorical profile, built for the 96-context
  mutational signature layout.

## Sets, hierarchies and networks

* `upset()`: set intersections for more sets than a Venn diagram can draw.
  `upset_intersections()` computes exclusive intersections, so columns sum to the
  union with no element counted twice.
* `treemap()`: hierarchical gene-set and pathway composition.
* `network()`: large biological networks, with directed edges, per-edge colour
  and node-click selection that pushes the clicked id to
  `input$<outputId>_selected` in Shiny.

## Genome and chromatin

* `hic()`: Hi-C contact matrices with level-of-detail tiling.
