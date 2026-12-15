#' Expression heatmap
#'
#' `bioheatmap()` draws a heatmap of a large expression matrix (samples x genes)
#' on the GPU. The matrix is uploaded to the GPU as a single texture and
#' colormapped in a fragment shader (via `regl`), so matrices with a million or
#' more cells stay interactive as they pan and zoom. The colorbar legend and the row and column
#' tick labels are vector overlays. When rows or columns are too tight for every
#' label, every second, third or fourth label is drawn, and zooming in shows the
#' rest.
#'
#' A matrix with more rows or columns than the plot has pixels is pooled for
#' drawing: each pixel shows the mean of the cells under it, so a lone outlier
#' row still shows, fainter the more rows share its pixel. A matrix with more
#' rows or columns than the GPU's texture limit is averaged in blocks of two or
#' more rows (or columns) to fit. When the view is zoomed in far enough that
#' each row and column in it has a pixel of its own, it shows every row and
#' column once it stops moving.
#'
#' A click on a row label selects that row, and a click with Shift, Ctrl or
#' Cmd held adds it to the selection or takes it out. The rows not selected
#' fade. With `link_key = "column"` the column labels select columns.
#'
#' The function is exported as `bioheatmap()`, with the alias
#' `heatmap_plotomics()`, so that it does not mask [stats::heatmap()].
#'
#' @param mat A numeric matrix (rows x columns), or a data frame whose columns
#'   are all numeric, which is read as a matrix. `rownames(mat)` and
#'   `colnames(mat)`, when present, become the row and column tick labels. A
#'   missing cell (`NA`, `NaN` or an infinite value) is drawn grey and left out
#'   of the colour range and the z-score, with a warning. Where several rows or
#'   columns share a pixel, the pixel shows the mean of their finite cells, so
#'   it is grey only when all of them are missing.
#' @param colormap Color ramp: sequential `"viridis"` or `"ltc"` (an earthy
#'   teal to sand to rust ramp), or diverging `"rdbu"` or `"ltcdiv"` (its
#'   counterpart, neutral cream at the midpoint). `NULL` (the default) uses
#'   `"rdbu"` when `z_score` is `TRUE`, so values above and below the row
#'   mean get opposite colours, and `"viridis"` otherwise.
#' @param z_score Logical. If `TRUE`, each row is z-score normalized before
#'   coloring (a row-centered heatmap).
#' @param vmin,vmax Lower and upper clamp of the color domain. `NULL` (the
#'   default) auto-scales from the data. For a diverging colormap the auto
#'   domain is symmetric about zero, and a positive `vmax` or a negative `vmin`
#'   given alone is mirrored about zero, so zero keeps the neutral colour.
#' @param show_colorbar Logical. Whether to draw the colorbar legend.
#' @param legend_title Colorbar title. `NULL` (the default) uses `"value"`, or
#'   `"z-score"` when `z_score = TRUE`.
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
#' @param width,height Widget dimensions (any valid CSS size).
#' @param element_id Optional explicit DOM id.
#' @param link_group Name of a link group: a selection or hover in this plot
#'   then shows in the other plots of the group, as [link_plots()] describes.
#'   `NULL` (the default) links the plot to none.
#' @param link_key What the heatmap matches with the marks of linked plots:
#'   `"row"` (the default when `NULL`) its rows, by their row names, or
#'   `"column"` its columns, by their column names.
#' @param legend_position Where the colour bar goes: `"right"`, the default,
#'   upright beside the matrix; `"top"` or `"bottom"`, flat in a band above
#'   the matrix or under its column labels, which gives the matrix the full
#'   width; or `"none"`, as `show_colorbar = FALSE`.
#' @param title,subtitle,caption Optional text around the plot, each a
#'   single string. The title goes at the top left in semibold, and the
#'   subtitle under it in a muted colour, on up to two lines. The caption goes
#'   at the bottom left in a smaller muted font, such as for the source of the
#'   data. The plot takes the height they leave, and the PNG and SVG exports
#'   keep them. `NULL` or `NA`, the default, draws none.
#' @return An `htmlwidget` object.
#' @example man-roxygen/ex-bulk.R
#' @examples
#'
#' set.seed(1)
#' bulk <- generate_bulk()
#' # The genes are in module order and the samples in time order.
#' bioheatmap(bulk$expr,
#'   z_score = TRUE,
#'   title = "Gene modules over 24 hours of a treatment",
#'   subtitle = "generated data, 200 genes in 16 samples (4 donors, 4 times)"
#' )
#' @export
bioheatmap <- function(mat,
                       colormap = NULL,
                       z_score = FALSE,
                       vmin = NULL,
                       vmax = NULL,
                       show_colorbar = TRUE,
                       legend_title = NULL,
                       theme = NULL,
                       width = NULL,
                       height = NULL,
                       element_id = NULL,
                       link_group = NULL,
                       link_key = NULL,
                       legend_position = "right",
                       title = NULL,
                       subtitle = NULL,
                       caption = NULL) {
  if (is.data.frame(mat)) {
    text <- names(mat)[!vapply(mat, is.numeric, logical(1))]
    if (length(text) > 0L) {
      stop(sprintf(
        "`mat` has to hold numbers only; these columns are not numeric: %s.",
        paste(utils::head(text, 5), collapse = ", ")
      ), call. = FALSE)
    }
    # Row names that are not the default 1, 2, ... stay as row labels.
    mat <- as.matrix(mat)
  }
  if (!is.matrix(mat) || !is.numeric(mat)) {
    stop("`mat` must be a numeric matrix.", call. = FALSE)
  }
  if (!is.null(colormap)) {
    colormap <- match.arg(colormap, c("viridis", "rdbu", "ltc", "ltcdiv"))
  }

  nrows <- nrow(mat)
  ncols <- ncol(mat)
  bv_require_nonempty(nrows * ncols, "mat")

  # Row-major numeric vector: element (r, c) at index (r - 1) * ncols + c.
  # R stores matrices column-major, so transpose before flattening.
  values <- bv_require_numeric(as.vector(t(mat)), "mat")
  bv_check_finite(values, "mat")

  columns <- list(values = values)

  meta <- list(nrows = nrows, ncols = ncols)
  if (!is.null(rownames(mat))) {
    meta$rowLabels <- as.character(rownames(mat))
  }
  if (!is.null(colnames(mat))) {
    meta$colLabels <- as.character(colnames(mat))
  }

  options <- list(
    zScore = z_score,
    showColorbar = show_colorbar
  )
  # A NULL colormap, clamp or title drops the key (assigning NULL removes a
  # list element), and the browser then uses its default: "rdbu" for
  # z-scores and "viridis" otherwise, "auto" for a clamp, and "value" or
  # "z-score" for the title.
  options$colormap <- colormap
  options$vmin <- vmin
  options$vmax <- vmax
  options$legendTitle <- legend_title
  if (!is.null(theme)) options$theme <- theme
  options$linkKey <- bv_heatmap_link_key(link_key)
  options$linkGroup <- bv_link_group(link_group)
  options$legendPosition <- bv_legend_position(legend_position)

  options <- bv_titles(options, title, subtitle, caption)
  plotomics_widget(
    "heatmap", columns,
    meta = meta,
    options = options,
    width = width, height = height, element_id = element_id,
    array_meta = c("rowLabels", "colLabels")
  )
}

#' @rdname bioheatmap
#' @export
heatmap_plotomics <- bioheatmap

#' Shiny bindings for bioheatmap
#'
#' Output and render functions that put a [bioheatmap()] widget in a Shiny app
#' or an interactive R Markdown or Quarto document.
#'
#' In a Shiny app, the rows selected by a click on their labels go back to the
#' server as `input$<output_id>_selected`: a 0-based integer vector of the
#' rows (the columns with `link_key = "column"`). For example,
#' `bioheatmapOutput("hm")` fills `input$hm_selected`. The value updates after
#' every selection and is `NULL` until the first one. A selection the plot
#' takes from its link group (see [link_plots()]) goes there too.
#'
#' @param output_id Output variable to read from.
#' @param width,height Element size, passed to
#'   [htmlwidgets::shinyWidgetOutput()].
#' @param expr An expression that generates a [bioheatmap()] widget.
#' @param env The environment in which to evaluate `expr`.
#' @param quoted Whether `expr` is already quoted. Defaults to `FALSE`.
#' @return `bioheatmapOutput()` returns a Shiny output UI element;
#'   `renderBioheatmap()` returns a Shiny render function.
#' @examples
#' if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
#'   ui <- shiny::fluidPage(bioheatmapOutput("hm"))
#'   server <- function(input, output) {
#'     output$hm <- renderBioheatmap({
#'       bioheatmap(matrix(rnorm(200), 20, 10))
#'     })
#'   }
#'   shiny::shinyApp(ui, server)
#' }
#' @name bioheatmap-shiny
#' @export
bioheatmapOutput <- function(output_id, width = "100%", height = "480px") {
  htmlwidgets::shinyWidgetOutput(output_id, "heatmap", width, height,
    package = "plotomics"
  )
}

#' @rdname bioheatmap-shiny
#' @export
renderBioheatmap <- function(expr, env = parent.frame(), quoted = FALSE) {
  if (!quoted) {
    expr <- substitute(expr)
  }
  htmlwidgets::shinyRenderWidget(expr, bioheatmapOutput, env, quoted = TRUE)
}
