#' Track of values along an axis
#'
#' `track()` draws bars, a line or an area of values along an axis of
#' positions, such as the column sums of a heatmap, a covariate per sample,
#' or read coverage along a chromosome. Put it in [stack_plots()] with a
#' heatmap, a clustermap, a Hi-C map or a lollipop plot to line it up with
#' their columns, rows, bins or residues.
#'
#' With `x`, each value sits at the position `x` gives, such as a genome
#' coordinate. Without it, value `i` takes slot `i`, in order, as column `i`
#' of a heatmap does. A horizontal track (the default) runs the positions
#' left to right and the values up; a vertical track runs the positions top
#' to bottom, as the rows of a heatmap, and the values to the right.
#'
#' Where the values in view outnumber the pixels along the axis, each pixel
#' column draws the lowest and the highest value under it, so a narrow peak
#' still shows among a million points. The tooltip reads the exact value
#' under the pointer. The wheel zooms the positions, a drag pans them, and a
#' double-click or the reset button shows them all again.
#'
#' @param values A numeric vector: the value of each item. A missing value
#'   draws nothing, and a line breaks there. A named vector, such as
#'   `colSums(m)`, gives its names as `labels`.
#' @param x Optional numeric vector of positions, one per value, such as
#'   genome coordinates, each a finite number, in any order. `NULL` (the
#'   default) puts the values in order, one per slot.
#' @param type How the values are drawn: `"bar"` (the default), `"line"` or
#'   `"area"`.
#' @param labels Optional names of the items, one per value, for the
#'   tooltip and, without `x`, for the axis of the positions.
#' @param group Optional group of each item, a vector or factor with one
#'   entry per value. The marks take the colour of their group, from
#'   `theme$categorical`, with a legend. A factor keeps its level order;
#'   other values go in order of first appearance.
#' @param orientation `"horizontal"` (the default) or `"vertical"`, for a
#'   track beside the rows of a heatmap.
#' @param color The colour of the marks when there is no `group`, a single
#'   colour. `NULL` takes the first colour of `theme$categorical`.
#' @param x_domain,y_domain Optional range of the x or the y axis shown, as
#'   `c(low, high)`. On the axis of the positions it shows that part of
#'   them, until a zoom, a pan or a reset; on the axis of the values it
#'   fixes the range, which otherwise runs from 0 (for bars and areas) to the
#'   largest value. `NULL` (the default) shows all of them.
#' @param x_label,y_label Optional axis titles, each a single string.
#' @param position_axis Draw the axis of the positions with its tick labels:
#'   `TRUE` or `FALSE`. `NULL` (the default) draws it with `x` and leaves it
#'   out without, since the plot next to the track labels the slots.
#' @param zoom Zoom the positions with the wheel and pan them by drag:
#'   `TRUE` (the default) or `FALSE`.
#' @param legend_position Where the legend of the groups goes: `"right"`
#'   (the default), `"top"`, `"bottom"` or `"none"`. In a stack the stack
#'   draws one legend for every plot.
#' @param legend_title Optional title of the legend, a single string.
#' @inheritParams hic
#' @return An `htmlwidget` object.
#' @seealso [stack_plots()] to line a track up with other plots.
#' @example man-roxygen/ex-signal.R
#' @examples
#'
#' set.seed(1)
#' # Library size per sample, as bars coloured by condition. Library sizes
#' # vary about log-normally around their median.
#' reads <- setNames(round(rlnorm(12, log(30), 0.25), 1), paste0("S", 1:12))
#' track(reads, group = rep(c("treated", "control"), each = 6),
#'   y_label = "reads (M)", legend_title = "condition",
#'   title = "Library size per sample",
#'   subtitle = "generated data, 12 samples"
#' )
#'
#' # ChIP-seq coverage along a chromosome, as an area.
#' pos <- seq(1e6, 2e6, by = 50)
#' coverage <- generate_signal(pos, peaks = sample(pos, 30))
#' track(coverage,
#'   x = pos, type = "area", y_label = "reads per 50 bp",
#'   title = "ChIP-seq peaks along 1 Mb",
#'   subtitle = "generated data, 30 peaks in 20,001 bins of 50 bp"
#' )
#' @export
track <- function(values,
                  x = NULL,
                  type = c("bar", "line", "area"),
                  labels = NULL,
                  group = NULL,
                  orientation = c("horizontal", "vertical"),
                  color = NULL,
                  x_domain = NULL,
                  y_domain = NULL,
                  x_label = NULL,
                  y_label = NULL,
                  position_axis = NULL,
                  zoom = TRUE,
                  legend_position = c("right", "top", "bottom", "none"),
                  legend_title = NULL,
                  theme = NULL,
                  width = NULL,
                  height = NULL,
                  element_id = NULL,
                  title = NULL,
                  subtitle = NULL,
                  caption = NULL) {
  type <- match.arg(type)
  orientation <- match.arg(orientation)
  legend_position <- match.arg(legend_position)
  if (is.null(labels) && !is.null(names(values))) labels <- names(values)
  values <- bv_require_numeric(unname(values), "values")
  n <- length(values)
  bv_require_nonempty(n, "values", "value")
  columns <- list(y = values)
  if (!is.null(x)) {
    x <- bv_require_numeric(unname(x), "x")
    if (length(x) != n) {
      stop(sprintf(
        "`x` has %d entries; it has to have one per value (%d).",
        length(x), n
      ), call. = FALSE)
    }
    if (!all(is.finite(x))) {
      stop("`x` has to hold finite numbers.", call. = FALSE)
    }
    columns$x <- x
  }
  if (!is.null(labels)) {
    if (length(labels) != n) {
      stop(sprintf(
        "`labels` has %d entries; it has to have one per value (%d).",
        length(labels), n
      ), call. = FALSE)
    }
    columns$label <- as.character(labels)
  }
  meta <- list()
  if (!is.null(group)) {
    if (length(group) != n) {
      stop(sprintf(
        "`group` has %d entries; it has to have one per value (%d).",
        length(group), n
      ), call. = FALSE)
    }
    if (is.factor(group)) meta$groups <- levels(group)
    columns$group <- as.character(group)
  }

  options <- list(
    type = type,
    orientation = orientation,
    zoom = bv_require_flag(zoom, "zoom"),
    legendPosition = legend_position
  )
  if (!is.null(color)) {
    options$color <- bv_colour(track_text(color, "color"))
  }
  if (!is.null(x_domain)) options$xDomain <- track_range(x_domain, "x_domain")
  if (!is.null(y_domain)) options$yDomain <- track_range(y_domain, "y_domain")
  if (!is.null(x_label)) options$xLabel <- track_text(x_label, "x_label")
  if (!is.null(y_label)) options$yLabel <- track_text(y_label, "y_label")
  if (!is.null(position_axis)) {
    options$positionAxis <- bv_require_flag(position_axis, "position_axis")
  }
  if (!is.null(legend_title)) {
    options$legendTitle <- track_text(legend_title, "legend_title")
  }
  if (!is.null(theme)) options$theme <- theme

  options <- bv_titles(options, title, subtitle, caption)
  widget <- plotomics_widget(
    "track", columns,
    meta = meta,
    options = options,
    width = width, height = height, element_id = element_id,
    array_meta = "groups",
    array_options = c("xDomain", "yDomain")
  )
  # A track is a strip: shorter than the plots it goes with.
  widget$sizingPolicy$defaultHeight <- 240
  widget
}

#' A single string, else an error
#' @noRd
track_text <- function(x, name) {
  if (!is.character(x) || length(x) != 1L || is.na(x)) {
    stop(sprintf("`%s` has to be a single string.", name), call. = FALSE)
  }
  x
}

#' A range of two finite numbers, the low one first, else an error
#' @noRd
track_range <- function(x, name) {
  if (!is.numeric(x) || length(x) != 2L || !all(is.finite(x)) ||
    x[[2]] <= x[[1]]) {
    stop(sprintf(
      "`%s` has to be two finite numbers, the low one first.", name
    ), call. = FALSE)
  }
  as.numeric(unname(x))
}

#' Shiny bindings for track
#'
#' Output and render functions that put a [track()] widget in a Shiny app or
#' an interactive R Markdown or Quarto document.
#'
#' @param output_id Output variable to read from.
#' @param width,height Element size, passed to
#'   [htmlwidgets::shinyWidgetOutput()].
#' @param expr An expression that generates a [track()] widget.
#' @param env The environment in which to evaluate `expr`.
#' @param quoted Whether `expr` is already quoted. Defaults to `FALSE`.
#' @return `trackOutput()` returns a Shiny output UI element; `renderTrack()`
#'   returns a Shiny render function.
#' @examples
#' if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
#'   ui <- shiny::fluidPage(trackOutput("t"))
#'   server <- function(input, output) {
#'     output$t <- renderTrack({
#'       track(runif(20))
#'     })
#'   }
#'   shiny::shinyApp(ui, server)
#' }
#' @name track-shiny
#' @export
trackOutput <- function(output_id, width = "100%", height = "240px") {
  htmlwidgets::shinyWidgetOutput(output_id, "track", width, height,
    package = "plotomics"
  )
}

#' @rdname track-shiny
#' @export
renderTrack <- function(expr, env = parent.frame(), quoted = FALSE) {
  if (!quoted) {
    expr <- substitute(expr)
  }
  htmlwidgets::shinyRenderWidget(expr, trackOutput, env, quoted = TRUE)
}
