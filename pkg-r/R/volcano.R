#' Volcano plot
#'
#' `volcano()` draws a volcano plot of differential-expression results on the
#' GPU. WebGL (via regl-scatterplot) renders the points, so hundreds of
#' thousands to millions of genes or features stay interactive. Axes, threshold
#' guides and gene labels are drawn as vector overlays. Up to 100,000 genes,
#' each point has a thin outline in the theme background colour, so points
#' that overlap stay distinct. Past that the points have no outline, as it
#' slows drawing.
#'
#' @param data A data frame with numeric columns `x` (log2 fold change) and `y`
#'   (`-log10` p-value). An optional `label` column supplies gene names for
#'   tooltips and top-hit labels. A `y` of `Inf` (p = 0) is drawn just above the
#'   highest finite value and the p-value threshold, and counts as significant.
#'   Rows with `NA` or `NaN` in `x` or `y`, or a `y` of `-Inf`, are not drawn,
#'   and a warning gives their count. Python gives the same warning.
#' @param fc_threshold Absolute log2 fold-change cutoff for calling a hit.
#' @param p_threshold P-value cutoff (applied on the `-log10` scale).
#' @param point_size Point diameter in pixels.
#' @param opacity Point opacity in `[0, 1]`.
#' @param colors Optional named list of hex colors for the three point classes:
#'   `up`, `down` and `ns` (not significant). `NULL` (the default) uses the
#'   component's built-in palette.
#' @param x_label,y_label Axis titles.
#' @param show_threshold_lines Draw the fold-change and p-value threshold
#'   guides. The axes then always reach the guides, also when no gene passes.
#' @param label_top_n Number of top up- and down-regulated genes to label. `Inf`
#'   labels every up- and down-regulated gene, as in [lollipop()], and `0`
#'   labels none. The up and down genes take turns for room, most significant
#'   first, so neither side loses all its labels. Each label goes next to its
#'   point, or a little further out with a leader line, inside the plot and
#'   clear of the other labels and the labelled points. When the labels do not
#'   all fit, the most significant keep theirs: a label with no free place
#'   near its point is left out. The labels are placed again after each pan
#'   and zoom.
#' @param select_labels Optional character vector of genes to label whatever
#'   their p-value, fold change and `label_top_n`, matched against the `label`
#'   column. Their labels are placed first, and one with no free place next to
#'   its point is drawn over the others. A name not in `label` gives a
#'   warning.
#' @param bounded_view Keep pan and zoom inside the data: zooming out stops at
#'   the view that shows all of it, a pan stops at its edges, and zooming in
#'   stops at 1/10,000 of its range. `FALSE` lets the view move freely. Either
#'   way, a double-click or the reset button in the top right corner of the plot
#'   goes back to the view of all the data.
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
#' @param link_key Name of the column of `data` whose values match marks
#'   across linked plots, such as gene names. `NULL` (the default) takes
#'   the `label` column, or the row number when `data` has none.
#' @param legend_position Where the legend of the up, down and not
#'   significant classes goes: `"none"`, the default, draws none; `"right"`,
#'   in a column right of the plot; `"top"`, in a row above it; or `"bottom"`,
#'   in a row under it. Hovering a legend entry fades the genes of the other
#'   classes and their labels. A click keeps one class picked out until a
#'   second click on it or a click on empty space.
#' @param title,subtitle,caption Optional text around the plot, each a
#'   single string. The title goes at the top left in semibold, and the
#'   subtitle under it in a muted colour, on up to two lines. The caption goes
#'   at the bottom left in a smaller muted font, such as for the source of the
#'   data. The plot takes the height they leave, and the PNG and SVG exports
#'   keep them. `NULL` or `NA`, the default, draws none.
#' @return An `htmlwidget` object.
#' @example man-roxygen/ex-de.R
#' @examples
#'
#' set.seed(1)
#' de <- generate_de(12000)
#' df <- data.frame(
#'   x = de$log2FoldChange,
#'   y = -log10(de$padj),
#'   label = de$gene
#' )
#' volcano(df,
#'   y_label = "-log10 adjusted p-value",
#'   title = "Genes changed by a treatment",
#'   subtitle = "generated data, 12,000 genes, 4 samples against 4"
#' )
#' @export
volcano <- function(data,
                    fc_threshold = 1,
                    p_threshold = 0.05,
                    point_size = 3,
                    opacity = 0.8,
                    colors = NULL,
                    x_label = "log2 fold change",
                    y_label = "-log10 p-value",
                    show_threshold_lines = TRUE,
                    label_top_n = 10,
                    select_labels = NULL,
                    bounded_view = TRUE,
                    theme = NULL,
                    width = NULL,
                    height = NULL,
                    element_id = NULL,
                    link_group = NULL,
                    link_key = NULL,
                    legend_position = "none",
                    title = NULL,
                    subtitle = NULL,
                    caption = NULL) {
  if (!is.data.frame(data)) {
    stop("`data` must be a data frame.", call. = FALSE)
  }
  if (!all(c("x", "y") %in% names(data))) {
    stop("`data` must contain columns `x` and `y`.", call. = FALSE)
  }
  bv_require_nonempty(nrow(data), "data")
  bounded_view <- bv_require_flag(bounded_view, "bounded_view")
  legend_positions <- c("top", "bottom", "right", "none")
  if (!is.character(legend_position) || length(legend_position) != 1L ||
    !(legend_position %in% legend_positions)) {
    stop(
      "`legend_position` has to be one of \"top\", \"bottom\", \"right\" ",
      "or \"none\".",
      call. = FALSE
    )
  }

  # [[ ]] reads a column by its exact name: `$` would take `x_umap` for a
  # missing `x`.
  x <- bv_require_numeric(data[["x"]], "x")
  bv_check_finite(x, "x")
  y <- bv_require_numeric(data[["y"]], "y")
  # -log10(0) is Inf (p = 0). Those genes are kept and drawn at the top. JSON
  # has no Inf, so their rows go in `meta`. The warning counts only the rows
  # the browser leaves out, with the words Python uses.
  y_inf <- which(is.infinite(y) & y > 0)
  y_gone <- sum(is.na(y) | (is.infinite(y) & y < 0))
  if (y_gone > 0L) {
    warning(sprintf(paste0(
      "`y` has %d value(s) that are missing (NA or NaN) or -Inf; those rows ",
      "are not drawn."
    ), y_gone), call. = FALSE)
  }
  # JSON has no Inf either, so Inf labels are asked for as one per gene.
  if (is.numeric(label_top_n) && length(label_top_n) == 1L &&
      is.infinite(label_top_n)) {
    label_top_n <- if (label_top_n > 0) nrow(data) else 0L
  }

  columns <- list(x = x, y = y)
  if ("label" %in% names(data)) {
    columns$label <- as.character(data[["label"]])
  }
  select_labels <- bv_select_labels(select_labels, columns$label)
  meta <- list()
  if (length(y_inf) > 0L) meta$yInfinite <- I(as.integer(y_inf - 1L))

  options <- list(
    fcThreshold = fc_threshold,
    pThreshold = p_threshold,
    pointSize = point_size,
    opacity = opacity,
    xLabel = x_label,
    yLabel = y_label,
    showThresholdLines = show_threshold_lines,
    labelTopN = label_top_n,
    boundedView = bounded_view,
    legendPosition = legend_position
  )
  if (!is.null(select_labels)) options$selectLabels <- select_labels
  if (!is.null(colors)) options$colors <- bv_colour(colors)
  if (!is.null(theme)) options$theme <- theme
  keys <- bv_link_key_column(data, link_key)
  if (!is.null(keys)) {
    columns$key <- keys
    options$linkKey <- "key"
  }
  options$linkGroup <- bv_link_group(link_group)

  options <- bv_titles(options, title, subtitle, caption)
  plotomics_widget(
    "volcano", columns,
    meta = meta,
    options = options,
    width = width, height = height, element_id = element_id,
    array_options = "selectLabels"
  )
}

#' Check the genes `select_labels` names
#'
#' @param select_labels The argument: `NULL`, or a character vector or factor.
#' @param label The `label` column as text, or `NULL` when `data` has none.
#' @return `NULL`, or the names as a character vector without `NA`.
#' @keywords internal
#' @noRd
bv_select_labels <- function(select_labels, label) {
  if (is.null(select_labels)) {
    return(NULL)
  }
  if (!(is.character(select_labels) || is.factor(select_labels))) {
    stop("`select_labels` has to be a character vector of gene labels.",
      call. = FALSE
    )
  }
  if (is.null(label)) {
    stop(
      "`select_labels` names genes by their `label`, so `data` has to have ",
      "a `label` column.",
      call. = FALSE
    )
  }
  wanted <- unique(as.character(select_labels))
  wanted <- wanted[!is.na(wanted)]
  absent <- setdiff(wanted, label)
  if (length(absent) > 0L) {
    warning(sprintf(
      "`select_labels` names %d gene(s) not in the `label` column: %s.",
      length(absent), paste(utils::head(absent, 10L), collapse = ", ")
    ), call. = FALSE)
  }
  wanted
}

#' Shiny bindings for volcano
#'
#' Output and render functions that put a [volcano()] widget in a Shiny app or
#' an interactive R Markdown or Quarto document.
#'
#' In a Shiny app, the selected points go back to the server as
#' `input$<output_id>_selected`: a 0-based integer vector of their rows in
#' `data`. A click on a point selects it, and a drag with Shift held draws a
#' lasso. For example, `volcanoOutput("volcano")` fills
#' `input$volcano_selected`. The value updates after every selection and is
#' `NULL` until the first one. A double-click clears the selection. A
#' selection the plot takes from its link group (see [link_plots()]) goes
#' there too.
#'
#' @param output_id Output variable to read from.
#' @param width,height Element size, passed to
#'   [htmlwidgets::shinyWidgetOutput()].
#' @param expr An expression that generates a [volcano()] widget.
#' @param env The environment in which to evaluate `expr`.
#' @param quoted Whether `expr` is already quoted. Defaults to `FALSE`.
#' @return `volcanoOutput()` returns a Shiny output UI element;
#'   `renderVolcano()` returns a Shiny render function.
#' @examples
#' if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
#'   ui <- shiny::fluidPage(volcanoOutput("v"))
#'   server <- function(input, output) {
#'     output$v <- renderVolcano({
#'       volcano(data.frame(x = rnorm(100), y = abs(rnorm(100)) * 3))
#'     })
#'   }
#'   shiny::shinyApp(ui, server)
#' }
#' @name volcano-shiny
#' @export
volcanoOutput <- function(output_id, width = "100%", height = "480px") {
  htmlwidgets::shinyWidgetOutput(output_id, "volcano", width, height,
    package = "plotomics"
  )
}

#' @rdname volcano-shiny
#' @export
renderVolcano <- function(expr, env = parent.frame(), quoted = FALSE) {
  if (!quoted) {
    expr <- substitute(expr)
  }
  htmlwidgets::shinyRenderWidget(expr, volcanoOutput, env, quoted = TRUE)
}
