#' Stack plots on a shared axis
#'
#' `stack_plots()` puts plots one under the other, or side by side, and lines
#' them up on the axis they share. In a vertical stack (the default) the
#' plots share the x axis, so a [track()] over a heatmap puts one bar over
#' each column. In a horizontal stack they share the y axis, so a vertical
#' track beside a heatmap puts one bar beside each row.
#'
#' A zoom or a pan in a heatmap, a Hi-C map or a track moves the other plots
#' of the stack, and a double-click in any of them shows all the data again.
#' A track over a [clustermap()] follows its leaf order after clustering. A
#' lollipop plot does not zoom, so a stack with one keeps its whole protein
#' in view. The legends of tracks coloured by group show once, for the whole
#' stack, and the PNG and SVG exports give one image of every plot.
#'
#' A stack goes in a stack. A track over the columns of a heatmap and a
#' second one beside its rows make a vertical stack of the top track and a
#' horizontal stack of the heatmap and the side track; see the examples.
#'
#' @section Stacks in Shiny, R Markdown and Quarto:
#' A stack is one widget. It prints in the RStudio Viewer, R Markdown and
#' Quarto as a plot does, and goes in a Shiny app through [stackOutput()]
#' and [renderStack()]. The plots in a stack do not send their selection to
#' Shiny.
#'
#' @param ... Plots made by [track()], [bioheatmap()], [clustermap()],
#'   [hic()] or [lollipop()], or stacks made by `stack_plots()`: the top one
#'   first in a vertical stack, the left one first in a horizontal one. A
#'   single list of plots works too.
#' @param direction `"vertical"` (the default) or `"horizontal"`.
#' @param sizes Optional share of the stack each plot takes along
#'   `direction`, as positive weights, one per plot: `c(1, 3)` gives the
#'   second plot three times the room of the first. Titles and the padding
#'   at the two ends do not count in the shares. `NULL` (the default)
#'   gives each plot of a vertical stack a share by its own height, and the
#'   plots of a horizontal stack the same share.
#' @param gap Space between two plots in px, a single number of 0 or more.
#' @param legend_position Where the legend of the stack goes: `"right"` (the
#'   default), `"top"`, `"bottom"` or `"none"`.
#' @param theme Optional named list of theme overrides for the stack: its
#'   background, the text of its legend and its titles. Its `padding` entry
#'   is the space in px around the stack; the stack sets the padding of each
#'   plot to line them up. `NULL` uses the default theme.
#' @param width,height Widget dimensions (any valid CSS size). `NULL` height
#'   adds up the heights of the plots and the gaps in a vertical stack, and
#'   takes the tallest plot in a horizontal one.
#' @param element_id Optional explicit DOM id.
#' @param title,subtitle,caption Optional text around the whole stack, each
#'   a single string, as for every plot. `NULL` or `NA`, the default, draws
#'   none.
#' @return An `htmlwidget` object.
#' @seealso [track()] for the bars, lines and areas to stack.
#' @examples
#' set.seed(1)
#' m <- matrix(rnorm(20 * 12), 20, 12,
#'   dimnames = list(paste0("gene", 1:20), paste0("S", 1:12))
#' )
#' # A bar over each column of the heatmap.
#' stack_plots(
#'   track(colSums(abs(m)), y_label = "total"),
#'   bioheatmap(m),
#'   sizes = c(1, 3)
#' )
#'
#' # A second track beside the rows: a stack in a stack.
#' stack_plots(
#'   track(colSums(abs(m))),
#'   stack_plots(
#'     bioheatmap(m),
#'     track(rowMeans(m), orientation = "vertical"),
#'     direction = "horizontal", sizes = c(4, 1)
#'   ),
#'   sizes = c(1, 3)
#' )
#'
#' # Coverage over a Hi-C map: the track follows the map's zoom.
#' n <- 100
#' d <- abs(outer(seq_len(n), seq_len(n), `-`))
#' pos <- seq(1e6, by = 1000, length.out = 1000)
#' stack_plots(
#'   track(runif(1000, 10, 30), x = pos, type = "area"),
#'   hic(1000 / (d + 1), bin_size = 10000, start = 1e6),
#'   sizes = c(1, 3)
#' )
#' @export
stack_plots <- function(...,
                        direction = c("vertical", "horizontal"),
                        sizes = NULL,
                        gap = 8,
                        legend_position = c("right", "top", "bottom", "none"),
                        theme = NULL,
                        width = NULL,
                        height = NULL,
                        element_id = NULL,
                        title = NULL,
                        subtitle = NULL,
                        caption = NULL) {
  direction <- match.arg(direction)
  legend_position <- match.arg(legend_position)
  plots <- list(...)
  if (length(plots) == 1L && is.list(plots[[1]]) &&
    !inherits(plots[[1]], "htmlwidget")) {
    plots <- plots[[1]]
  }
  if (length(plots) == 0L) {
    stop("`stack_plots()` has to be given one or more plots.", call. = FALSE)
  }
  kinds <- vapply(seq_along(plots), function(i) {
    stack_plot_name(plots[[i]], i)
  }, character(1))
  if (!is.null(sizes)) {
    if (!is.numeric(sizes) || length(sizes) != length(plots) ||
      !all(is.finite(sizes)) || any(sizes <= 0)) {
      stop(sprintf(
        "`sizes` has to be %d positive numbers, one per plot.",
        length(plots)
      ), call. = FALSE)
    }
    sizes <- as.numeric(unname(sizes))
  }
  if (!is.numeric(gap) || length(gap) != 1L || !is.finite(gap) || gap < 0) {
    stop("`gap` has to be a single number of 0 or more.", call. = FALSE)
  }

  heights <- vapply(plots, stack_plot_height, numeric(1))
  if (is.null(sizes) && direction == "vertical") sizes <- heights
  # The height the stack takes where nothing else sets it.
  fallback <- if (direction == "vertical") {
    sum(heights) + gap * (length(plots) - 1L)
  } else {
    max(heights)
  }

  dependencies <- list()
  children <- lapply(seq_along(plots), function(i) {
    w <- plots[[i]]
    # Each plot as its own widget would send it.
    if (is.function(w$preRenderHook)) w <- w$preRenderHook(w)
    dependencies <<- c(
      dependencies, list(stack_bundle(kinds[[i]])), w$dependencies
    )
    list(name = kinds[[i]], data = w$x$data, options = w$x$options)
  })

  options <- list(
    direction = direction,
    gap = as.numeric(gap),
    legendPosition = legend_position
  )
  if (!is.null(sizes)) options$sizes <- sizes
  if (!is.null(theme)) options$theme <- theme
  options <- bv_titles(options, title, subtitle, caption)

  widget <- plotomics_widget(
    "stack", list(),
    meta = list(plots = children),
    options = options,
    width = width, height = height, element_id = element_id,
    array_options = "sizes"
  )
  widget$dependencies <- c(widget$dependencies, dependencies)
  widget$sizingPolicy$defaultHeight <- fallback
  widget
}

#' The plots a stack takes, by the name of their widget
#' @noRd
stack_kinds <- c("track", "heatmap", "clustermap", "hic", "lollipop", "stack")

#' The widget name of plot `i` of a stack, or a clear error
#' @noRd
stack_plot_name <- function(w, i) {
  name <- class(w)[1]
  if (!inherits(w, "htmlwidget") || !name %in% stack_kinds) {
    stop(sprintf(paste0(
      "`stack_plots()` takes plots made by track(), bioheatmap(), ",
      "clustermap(), hic(), lollipop() and stack_plots(); plot %d is a <%s>."
    ), i, name), call. = FALSE)
  }
  name
}

#' The height of a plot in px: its own, else the one it takes by default
#' @noRd
stack_plot_height <- function(w) {
  h <- w$height
  if (is.character(h) && length(h) == 1L && grepl("^[0-9.]+(px)?$", h)) {
    h <- as.numeric(sub("px$", "", h))
  }
  if (is.numeric(h) && length(h) == 1L && is.finite(h) && h > 0) {
    return(as.numeric(h))
  }
  h <- w$sizingPolicy$defaultHeight
  if (is.numeric(h) && length(h) == 1L && is.finite(h) && h > 0) {
    return(as.numeric(h))
  }
  plotomics_height(class(w)[1])
}

#' The script of a plot's component, which the stack draws it with
#' @noRd
stack_bundle <- function(name) {
  htmltools::htmlDependency(
    name = paste0("plotomics-", name),
    version = "0.0.0",
    src = "htmlwidgets/lib/plotomics",
    package = "plotomics",
    script = paste0(name, ".js")
  )
}

#' Shiny bindings for stack_plots
#'
#' Output and render functions that put a [stack_plots()] widget in a Shiny
#' app or an interactive R Markdown or Quarto document.
#'
#' @param output_id Output variable to read from.
#' @param width,height Element size, passed to
#'   [htmlwidgets::shinyWidgetOutput()].
#' @param expr An expression that generates a [stack_plots()] widget.
#' @param env The environment in which to evaluate `expr`.
#' @param quoted Whether `expr` is already quoted. Defaults to `FALSE`.
#' @return `stackOutput()` returns a Shiny output UI element; `renderStack()`
#'   returns a Shiny render function.
#' @examples
#' if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
#'   m <- matrix(rnorm(200), 20, 10)
#'   ui <- shiny::fluidPage(stackOutput("s", height = "640px"))
#'   server <- function(input, output) {
#'     output$s <- renderStack({
#'       stack_plots(track(colSums(m)), bioheatmap(m), sizes = c(1, 3))
#'     })
#'   }
#'   shiny::shinyApp(ui, server)
#' }
#' @name stack-shiny
#' @export
stackOutput <- function(output_id, width = "100%", height = "720px") {
  htmlwidgets::shinyWidgetOutput(output_id, "stack", width, height,
    package = "plotomics"
  )
}

#' @rdname stack-shiny
#' @export
renderStack <- function(expr, env = parent.frame(), quoted = FALSE) {
  if (!quoted) {
    expr <- substitute(expr)
  }
  htmlwidgets::shinyRenderWidget(expr, stackOutput, env, quoted = TRUE)
}
