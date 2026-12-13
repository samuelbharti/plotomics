#' Volcano plot
#'
#' `volcano()` draws a volcano plot of differential-expression results on the
#' GPU. WebGL (via regl-scatterplot) renders the points, so hundreds of
#' thousands to millions of genes or features stay interactive. Axes, threshold
#' guides and gene labels are drawn as vector overlays.
#'
#' @param data A data frame with numeric columns `x` (log2 fold change) and `y`
#'   (`-log10` p-value). An optional `label` column supplies gene names for
#'   tooltips and top-hit labels. A `y` of `Inf` (p = 0) is drawn just above the
#'   highest finite value and the p-value threshold, and counts as significant.
#'   Rows with `NA` or `NaN` in `x` or `y`, or a `y` of `-Inf`, are not drawn,
#'   and a warning gives their count. Python gives the same warning.
#' @param fc_threshold Absolute log2 fold-change cutoff for calling a hit.
#' @param p_threshold P-value cutoff (applied on the `-log10` scale).
#' @param point_size Point radius in pixels.
#' @param opacity Point opacity in `[0, 1]`.
#' @param colors Optional named list of hex colors for the three point classes:
#'   `up`, `down` and `ns` (not significant). `NULL` (the default) uses the
#'   component's built-in palette.
#' @param x_label,y_label Axis titles.
#' @param show_threshold_lines Draw the fold-change and p-value threshold
#'   guides. The y axis then always reaches the p-value guide.
#' @param label_top_n Number of top up- and down-regulated genes to label. `Inf`
#'   labels every up- and down-regulated gene, as in [lollipop()], and `0`
#'   labels none.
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
#' @return An `htmlwidget` object.
#' @examples
#' set.seed(1)
#' df <- data.frame(
#'   x = rnorm(2000),
#'   y = abs(rnorm(2000)) * 3,
#'   label = paste0("GENE", seq_len(2000))
#' )
#' volcano(df)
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
                    bounded_view = TRUE,
                    theme = NULL,
                    width = NULL,
                    height = NULL,
                    element_id = NULL) {
  if (!is.data.frame(data)) {
    stop("`data` must be a data frame.", call. = FALSE)
  }
  if (!all(c("x", "y") %in% names(data))) {
    stop("`data` must contain columns `x` and `y`.", call. = FALSE)
  }
  bv_require_nonempty(nrow(data), "data")
  bounded_view <- bv_require_flag(bounded_view, "bounded_view")

  x <- bv_require_numeric(data$x, "x")
  bv_check_finite(x, "x")
  y <- bv_require_numeric(data$y, "y")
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
  if (!is.null(data$label)) {
    columns$label <- as.character(data$label)
  }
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
    boundedView = bounded_view
  )
  if (!is.null(colors)) options$colors <- bv_colour(colors)
  if (!is.null(theme)) options$theme <- theme

  plotomics_widget(
    "volcano", columns,
    meta = meta,
    options = options,
    width = width, height = height, element_id = element_id
  )
}

#' Shiny bindings for volcano
#'
#' Output and render functions that put a [volcano()] widget in a Shiny app or
#' an interactive R Markdown or Quarto document.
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
