#' Grouped categorical bar profile
#'
#' `bioprofile()` draws an ordered bar profile whose categories collapse into
#' coloured header blocks. It was built for the 96-context mutational signature
#' plot, where the bars are the trinucleotide contexts and the six blocks are
#' the substitution classes. That layout is conventional enough that readers
#' parse it without a legend. The widget works for any ordered categorical
#' profile that groups into runs, hence the generic name.
#'
#' Bars are drawn on a canvas, so a few thousand bins (a binned copy-number
#' profile, a coverage track) work as well as 96 contexts.
#'
#' Bars are drawn in the order given. For SBS96 that order is part of the
#' convention, so the component does not sort.
#'
#' The function is named `bioprofile()`, not `profile()`, so that attaching the
#' package does not mask the [stats::profile()] generic, which profiles a fitted
#' model's likelihood. [bioheatmap()] keeps clear of [stats::heatmap()] the same
#' way. `profile_plotomics()` is an alias, to match `heatmap_plotomics()`.
#'
#' @param data A data frame with a numeric `value` column. Optional `group`
#'   (category per bar, whose contiguous runs become the header blocks) and
#'   `label` (per-bar tick label) columns.
#' @param groups Character vector fixing the group order and colour assignment.
#'   Defaults to order of appearance.
#' @param group_colors One hex colour per group. `NULL` uses the component's
#'   categorical palette.
#' @param title Optional title over the plot, a single string, at the top
#'   left in semibold, as the `title` of every plot. `NULL` or `NA`, the
#'   default, draws none.
#' @param bar_width Fraction of each slot the bar occupies, in `(0, 1]`.
#' @param as_fraction `TRUE` to show each value as a share of the total, in
#'   place of the raw count. Every finite value then has to be 0 or more.
#' @param show_header,show_bar_labels Toggle the header band and tick labels.
#'   A group name too long for its block is cut with an ellipsis, and hovering
#'   a block shows its group, its number of bars and their total.
#' @param y_label Axis label.
#' @param theme Optional named list of theme overrides.
#'   Its `padding` entry is the space in px between the edge of the widget and
#'   the plot: one number for every side, or numbers named `top`, `right`,
#'   `bottom` and `left` in a list or vector. A side left out keeps the default
#'   of 10.
#'   Its `categorical` entry is an ordered palette: the colours go to the groups
#'   in order, and names on the colours are not matched to them.
#'   A colour given as a CSS custom property, such as
#'   `background = "var(--bg)"`, takes the value the page gives it when the plot
#'   draws. When the page later changes the property, the parts drawn on a
#'   canvas keep the old colour until the plot draws again. To update them,
#'   resize the widget or render it again.
#' @param width,height Widget dimensions (any valid CSS size).
#' @param element_id Optional explicit DOM id.
#' @param subtitle,caption Optional text around the plot, each a single
#'   string. The subtitle goes under the title in a muted colour, on up to two
#'   lines. The caption goes at the bottom left in a smaller muted font, such
#'   as for the source of the data. The plot takes the height they leave, and
#'   the PNG and SVG exports keep them. `NULL` or `NA`, the default, draws
#'   none.
#' @return An `htmlwidget` object.
#' @examples
#' df <- data.frame(
#'   value = c(3, 5, 2, 8),
#'   group = c("C>A", "C>A", "C>T", "C>T"),
#'   label = c("ACA", "ACC", "TCA", "TCT")
#' )
#' bioprofile(df)
#' @export
bioprofile <- function(data,
                       groups = NULL,
                       group_colors = NULL,
                       title = NULL,
                       bar_width = 0.62,
                       as_fraction = FALSE,
                       show_header = TRUE,
                       show_bar_labels = TRUE,
                       y_label = "mutations",
                       theme = NULL,
                       width = NULL,
                       height = NULL,
                       element_id = NULL,
                       subtitle = NULL,
                       caption = NULL) {
  if (!is.data.frame(data)) {
    stop("`data` must be a data frame.", call. = FALSE)
  }
  if (is.null(data$value)) {
    stop("`data` must contain a `value` column.", call. = FALSE)
  }
  bv_require_nonempty(nrow(data), "data")
  if (bar_width <= 0 || bar_width > 1) {
    stop("`bar_width` must be in (0, 1].", call. = FALSE)
  }
  # One TRUE or FALSE, so the check below and the plot read it alike.
  if (!is.logical(as_fraction) || length(as_fraction) != 1L ||
    is.na(as_fraction)) {
    stop("`as_fraction` must be a single true or false value.", call. = FALSE)
  }

  value <- bv_require_numeric(data$value, "value")
  bv_check_finite(value, "value")
  # Shares of a total with negative values are not defined.
  if (as_fraction) {
    negative <- sum(is.finite(value) & value < 0)
    if (negative > 0L) {
      stop(sprintf(
        "`as_fraction` needs every `value` to be 0 or more; found %d negative value(s).",
        negative
      ), call. = FALSE)
    }
  }
  columns <- list(value = value)

  grp <- if (!is.null(data$group)) as.character(data$group) else NULL
  if (!is.null(grp)) columns$group <- grp
  if (!is.null(data$label)) columns$label <- as.character(data$label)

  meta <- list()
  if (is.null(groups) && !is.null(grp)) groups <- unique(grp)
  if (!is.null(groups)) {
    groups <- as.character(groups)
    unknown <- setdiff(unique(grp), groups)
    if (length(unknown) > 0L) {
      stop(sprintf(
        "group(s) not present in `groups`: %s",
        paste(unknown, collapse = ", ")
      ), call. = FALSE)
    }
    meta$groups <- I(groups)
    if (!is.null(group_colors)) {
      if (length(group_colors) != length(groups)) {
        stop("`group_colors` must have one entry per group.", call. = FALSE)
      }
      meta$groupColors <- I(bv_colour(as.character(group_colors)))
    }
  }
  title <- bv_title_text(title, "title")
  if (!is.null(title)) meta$title <- title

  options <- list(
    barWidth = bar_width,
    asFraction = as_fraction,
    showHeader = show_header,
    showBarLabels = show_bar_labels,
    yLabel = y_label
  )
  if (!is.null(theme)) options$theme <- theme

  options <- bv_titles(options, subtitle = subtitle, caption = caption)
  plotomics_widget(
    "profile", columns,
    meta = meta,
    options = options,
    width = width, height = height, element_id = element_id
  )
}

#' @rdname bioprofile
#' @export
profile_plotomics <- bioprofile

#' Shiny bindings for bioprofile
#'
#' Output and render functions that put a [bioprofile()] widget in a Shiny app
#' or an interactive R Markdown or Quarto document.
#'
#' @param output_id Output variable to read from.
#' @param width,height Element size, passed to
#'   [htmlwidgets::shinyWidgetOutput()].
#' @param expr An expression that generates a [bioprofile()] widget.
#' @param env The environment in which to evaluate `expr`.
#' @param quoted Whether `expr` is already quoted. Defaults to `FALSE`.
#' @return `bioprofileOutput()` returns a Shiny output UI element;
#'   `renderBioprofile()` returns a Shiny render function.
#' @examples
#' if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
#'   ui <- shiny::fluidPage(bioprofileOutput("bp"))
#'   server <- function(input, output) {
#'     output$bp <- renderBioprofile({
#'       bioprofile(data.frame(
#'         value = c(0.3, 0.5, 0.2),
#'         group = c("C>A", "C>G", "C>T")
#'       ))
#'     })
#'   }
#'   shiny::shinyApp(ui, server)
#' }
#' @name bioprofile-shiny
#' @export
bioprofileOutput <- function(output_id, width = "100%", height = "380px") {
  htmlwidgets::shinyWidgetOutput(output_id, "profile", width, height,
    package = "plotomics"
  )
}

#' @rdname bioprofile-shiny
#' @export
renderBioprofile <- function(expr, env = parent.frame(), quoted = FALSE) {
  if (!quoted) {
    expr <- substitute(expr)
  }
  htmlwidgets::shinyRenderWidget(expr, bioprofileOutput, env, quoted = TRUE)
}
