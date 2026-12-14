#' Clustered heatmap with dendrograms
#'
#' `clustermap()` draws a hierarchically clustered expression heatmap, in the
#' style of `seaborn.clustermap` and Morpheus. The matrix is drawn on a GPU or
#' canvas data layer, so large matrices stay smooth, and the dendrograms, tick
#' labels and colorbar are vector overlays. Agglomerative clustering reorders
#' the rows and columns, so structure appears as blocks along the diagonal. A
#' matrix with more rows or columns than the plot has pixels is pooled for
#' drawing: each pixel shows the mean of the cells under it, so a lone outlier
#' row still shows, fainter the more rows share its pixel.
#'
#' Clustering builds a full distance matrix, so its cost is at least `O(n^2)` in
#' the number of rows or columns, and it runs in the browser while the page
#' waits. `clustermap()` therefore clusters a dimension automatically only when
#' it has at most 1000 leaves, and a warning says when a larger one keeps its
#' order. For a larger matrix, cluster it in R, for example with
#' [stats::hclust()], and pass the result as `row_linkage` or `col_linkage`.
#' The heatmap itself can draw much larger matrices.
#'
#' @param mat A numeric matrix. Row and column names, if present, become the
#'   labels. Values go to the browser in row-major order. A missing cell (`NA`,
#'   `NaN` or an infinite value) is drawn grey, and distances between rows or
#'   columns use the cells both have, scaled up as [stats::dist()] does. Where
#'   several rows or columns share a pixel, the pixel shows the mean of their
#'   finite cells, so it is grey only when all of them are missing.
#' @param metric Distance metric for clustering: `"euclidean"` or
#'   `"correlation"` (1 - Pearson correlation).
#' @param linkage Agglomeration method: `"average"`, `"complete"` or `"ward"`.
#'   `"ward"` is Ward's method as `hclust(method = "ward.D2")` and scipy
#'   compute it, and it assumes the euclidean metric (a warning says so for
#'   correlation).
#' @param colormap Color ramp: sequential `"viridis"` or `"ltc"` (an earthy
#'   teal to sand to rust ramp), or diverging `"rdbu"` or `"ltcdiv"` (its
#'   counterpart, neutral cream at the midpoint), whose range is symmetric
#'   about zero. `NULL` (the default) uses `"rdbu"` when `z_score` is `TRUE`,
#'   so values above and below the row mean get opposite colours, and
#'   `"viridis"` otherwise.
#' @param vmin,vmax Ends of the colour range, each a single finite number.
#'   Values beyond an end take its colour. `NULL` takes the end from the data
#'   (after `z_score`). For a diverging colormap, and for z-scores, an end
#'   given alone is mirrored about `center`.
#' @param center The value that takes the middle colour of a diverging
#'   colormap, and of z-scores, a single finite number. `NULL` uses 0. A
#'   sequential colormap ignores it.
#' @param z_score Standardize each row to mean 0 and sd 1 before coloring.
#' @param cluster_rows,cluster_cols Cluster and reorder the rows or the columns.
#'   Ignored for an axis that has a precomputed `row_linkage` or `col_linkage`.
#' @param show_row_dendrogram,show_col_dendrogram Draw the row or column
#'   dendrogram.
#' @param show_labels Draw the row and column tick labels. When the cells are
#'   smaller than the text, every 2nd, 3rd or 4th label is drawn, and when
#'   they are smaller still, none.
#' @param legend_title Colorbar legend title.
#' @param theme Optional named list of theme overrides (colors, fonts, ...),
#'   merged over the component defaults in the browser. `NULL` uses the default
#'   theme.
#'   Its `padding` entry is the space in px between the edge of the widget and
#'   the plot: one number for every side, or numbers named `top`, `right`,
#'   `bottom` and `left` in a list or vector. A side left out keeps the default
#'   of 10.
#'   A colour given as a CSS custom property, such as
#'   `background = "var(--bg)"`, takes the value the page gives it when the plot
#'   draws. When the page later changes the property, the parts drawn on a
#'   canvas keep the old colour until the plot draws again. To update them,
#'   resize the widget or render it again.
#' @param row_linkage,col_linkage Optional precomputed leaf order or dendrogram,
#'   which skips clustering on that axis. An `hclust` object, such as
#'   `stats::hclust(dist(mat))` for the rows, draws its dendrogram. Otherwise
#'   an integer vector giving the 0-based leaf order, or a list with `order`
#'   (0-based) and `merges` (each a list with `left`, `right` and `height`;
#'   leaves are `0..n-1`, and internal node `k` is `n + k`).
#' @param width,height Widget dimensions (any valid CSS size).
#' @param element_id Optional explicit DOM id.
#' @param title,subtitle,caption Optional text around the plot, each a
#'   single string. The title goes at the top left in semibold, and the
#'   subtitle under it in a muted colour, on up to two lines. The caption goes
#'   at the bottom left in a smaller muted font, such as for the source of the
#'   data. The plot takes the height they leave, and the PNG and SVG exports
#'   keep them. `NULL` or `NA`, the default, draws none.
#' @return An `htmlwidget` object.
#' @examples
#' set.seed(1)
#' # Two blocks of genes, one with a raised mean and one with a lowered mean.
#' mat <- rbind(
#'   matrix(rnorm(20 * 10, mean = 2), nrow = 20),
#'   matrix(rnorm(20 * 10, mean = -2), nrow = 20)
#' )
#' rownames(mat) <- paste0("gene", seq_len(nrow(mat)))
#' colnames(mat) <- paste0("s", seq_len(ncol(mat)))
#' clustermap(mat, colormap = "rdbu", z_score = TRUE)
#' @export
clustermap <- function(mat,
                       metric = c("euclidean", "correlation"),
                       linkage = c("average", "complete", "ward"),
                       colormap = NULL,
                       vmin = NULL,
                       vmax = NULL,
                       center = NULL,
                       z_score = FALSE,
                       cluster_rows = TRUE,
                       cluster_cols = TRUE,
                       show_row_dendrogram = TRUE,
                       show_col_dendrogram = TRUE,
                       show_labels = TRUE,
                       legend_title = "value",
                       row_linkage = NULL,
                       col_linkage = NULL,
                       theme = NULL,
                       width = NULL,
                       height = NULL,
                       element_id = NULL,
                       title = NULL,
                       subtitle = NULL,
                       caption = NULL) {
  if (!is.matrix(mat)) {
    mat <- tryCatch(as.matrix(mat), error = function(e) {
      stop("`mat` must be a matrix (or coercible to one).", call. = FALSE)
    })
  }
  if (!is.numeric(mat)) {
    stop("`mat` must be a numeric matrix.", call. = FALSE)
  }
  metric <- match.arg(metric)
  linkage <- match.arg(linkage)
  if (linkage == "ward" && metric != "euclidean") {
    warning(
      "Ward linkage assumes euclidean distances; with `metric = \"",
      metric, "\"` its merge heights have no clear meaning.",
      call. = FALSE
    )
  }
  if (!is.null(colormap)) {
    colormap <- match.arg(colormap, c("viridis", "rdbu", "ltc", "ltcdiv"))
  }
  for (name in c("vmin", "vmax", "center")) {
    x <- get(name)
    if (!is.null(x) &&
      (!is.numeric(x) || length(x) != 1L || !is.finite(x))) {
      stop(sprintf("`%s` has to be a single finite number.", name),
        call. = FALSE
      )
    }
  }
  if (!is.null(vmin) && !is.null(vmax) && vmax <= vmin) {
    stop("`vmax` has to be greater than `vmin`.", call. = FALSE)
  }

  nr <- nrow(mat)
  nc <- ncol(mat)
  bv_require_nonempty(nr * nc, "mat")

  # Row-major flatten: t() then as.vector() walks columns of the transpose,
  # i.e. row 1 (all cols), row 2, ... which is the layout the JS core expects.
  values <- bv_require_numeric(as.vector(t(mat)), "mat")
  bv_check_finite(values, "mat")

  if (inherits(row_linkage, "hclust")) {
    row_linkage <- hclust_linkage(row_linkage, rownames(mat), "row_linkage")
  }
  if (inherits(col_linkage, "hclust")) {
    col_linkage <- hclust_linkage(col_linkage, colnames(mat), "col_linkage")
  }
  if (!is.null(row_linkage)) bv_check_linkage(row_linkage, nr, "row_linkage")
  if (!is.null(col_linkage)) bv_check_linkage(col_linkage, nc, "col_linkage")
  # Clustering runs in the browser, where it holds the page; past 1000 leaves
  # an axis keeps its order.
  for (axis in list(
    list("rows", nr, cluster_rows, row_linkage, "row_linkage"),
    list("columns", nc, cluster_cols, col_linkage, "col_linkage")
  )) {
    if (isTRUE(axis[[3]]) && is.null(axis[[4]]) && axis[[2]] > 1000L) {
      warning(sprintf(paste0(
        "`mat` has %d %s, more than the 1000 that are clustered in the ",
        "browser, so the %s keep their order. To order them, pass ",
        "`stats::hclust()` of them as `%s`."
      ), axis[[2]], axis[[1]], axis[[1]], axis[[5]]), call. = FALSE)
    }
  }

  meta <- list(nrows = nr, ncols = nc)
  rn <- rownames(mat)
  cn <- colnames(mat)
  if (!is.null(rn)) meta$rowLabels <- as.character(rn)
  if (!is.null(cn)) meta$colLabels <- as.character(cn)
  if (!is.null(row_linkage)) meta$rowLinkage <- row_linkage
  if (!is.null(col_linkage)) meta$colLinkage <- col_linkage

  options <- list(
    metric = metric,
    linkage = linkage,
    zScore = z_score,
    clusterRows = cluster_rows,
    clusterCols = cluster_cols,
    showRowDendrogram = show_row_dendrogram,
    showColDendrogram = show_col_dendrogram,
    showLabels = show_labels,
    legendTitle = legend_title
  )
  if (!is.null(vmin)) options$vmin <- as.numeric(vmin)
  if (!is.null(vmax)) options$vmax <- as.numeric(vmax)
  if (!is.null(center)) options$center <- as.numeric(center)
  # A NULL colormap drops the key, and the browser then draws "rdbu" for
  # z-scores and "viridis" otherwise.
  options$colormap <- colormap
  if (!is.null(theme)) options$theme <- theme

  options <- bv_titles(options, title, subtitle, caption)
  plotomics_widget(
    "clustermap", list(values = values),
    meta = meta,
    options = options,
    width = width, height = height, element_id = element_id,
    array_meta = c("rowLabels", "colLabels")
  )
}

#' A leaf order and dendrogram from an `hclust` object
#'
#' `hclust` counts leaves from 1 and writes a leaf as a negative number and an
#' earlier merge as a positive one. The browser counts leaves from 0 and
#' numbers merge `k` (from 0) as node `n + k`.
#'
#' @param h An `hclust` object.
#' @param names Row or column names of the matrix on that axis, or `NULL`.
#' @param name Argument name, for the error.
#' @noRd
hclust_linkage <- function(h, names, name) {
  n <- length(h$order)
  if (!is.null(names) && !is.null(h$labels) &&
    !identical(as.character(h$labels), as.character(names))) {
    stop(sprintf(paste0(
      "`%s` has to cluster the matrix on that axis, in its order: its ",
      "labels differ from the names of `mat`."
    ), name), call. = FALSE)
  }
  node <- function(e) if (e < 0) -e - 1 else n + e - 1
  merges <- lapply(seq_len(nrow(h$merge)), function(k) {
    list(
      left = as.integer(node(h$merge[k, 1])),
      right = as.integer(node(h$merge[k, 2])),
      height = as.numeric(h$height[k])
    )
  })
  list(order = as.integer(h$order - 1L), merges = merges)
}

#' Shiny bindings for clustermap
#'
#' Output and render functions that put a [clustermap()] widget in a Shiny app
#' or an interactive R Markdown or Quarto document.
#'
#' @param output_id Output variable to read from.
#' @param width,height Element size, passed to
#'   [htmlwidgets::shinyWidgetOutput()].
#' @param expr An expression that generates a [clustermap()] widget.
#' @param env The environment in which to evaluate `expr`.
#' @param quoted Whether `expr` is already quoted. Defaults to `FALSE`.
#' @return `clustermapOutput()` returns a Shiny output UI element;
#'   `renderClustermap()` returns a Shiny render function.
#' @examples
#' if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
#'   ui <- shiny::fluidPage(clustermapOutput("cm"))
#'   server <- function(input, output) {
#'     output$cm <- renderClustermap({
#'       clustermap(matrix(rnorm(200), 20, 10))
#'     })
#'   }
#'   shiny::shinyApp(ui, server)
#' }
#' @name clustermap-shiny
#' @export
clustermapOutput <- function(output_id, width = "100%", height = "560px") {
  htmlwidgets::shinyWidgetOutput(output_id, "clustermap", width, height,
    package = "plotomics"
  )
}

#' @rdname clustermap-shiny
#' @export
renderClustermap <- function(expr, env = parent.frame(), quoted = FALSE) {
  if (!quoted) {
    expr <- substitute(expr)
  }
  htmlwidgets::shinyRenderWidget(expr, clustermapOutput, env, quoted = TRUE)
}
