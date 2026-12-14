#' UpSet plot of set intersections
#'
#' `upset()` draws set intersections as a bar chart over a membership matrix.
#' Venn diagrams become hard to read past four sets. UpSet replaces the areas with an explicit matrix, so it scales to
#' dozens of sets and stays exact.
#'
#' Intersections are exclusive: a column counts the elements in exactly that
#' combination of sets and in no other set. The columns therefore sum to the
#' union, with no element counted twice, and a small `A + B` bar next to large
#' `A` and `B` bars is evidence of mutual exclusivity, not an artefact.
#' [upset_intersections()] computes them from a logical matrix.
#'
#' Each set takes a colour of its own by default, on its set-size bar, its
#' dots and the bar of the intersection that holds it alone; see `color_by`.
#' `highlight` colours chosen intersections on top.
#'
#' Hovering a column keeps its bar, its dots, and the names and set sizes of
#' its sets at full strength, fades the rest, and gives its sets and its size in
#' a tooltip. Hovering a set name or its set-size bar keeps that set's row and
#' the columns that hold the set.
#'
#' @param data A data frame with a numeric `size` column, one row per
#'   intersection, in the order to draw them. Sizes count elements, so each
#'   has to be 0 or more. Columns are at least 3 px wide: when more
#'   intersections are given than fit the widget, the plot draws the first
#'   ones that fit and says "first k of n intersections" in the corner.
#' @param sets Character vector of set names, top to bottom. A missing name
#'   (`NA`) reads "NA".
#' @param membership Logical or numeric matrix, intersections x sets, that
#'   says which sets each intersection belongs to: `TRUE`, or any number other
#'   than 0, marks a member, and `NA` does not.
#' @param set_sizes Numeric vector of per-set totals for the left-hand bars,
#'   each 0 or more.
#' @param total Universe size, shown in the corner.
#' @param bar_fraction Fraction of the height given to the intersection bars.
#'   Values below 0.2 or above 0.8 count as 0.2 or 0.8, so neither the bars
#'   nor the matrix vanish. When the matrix rows would be too short for the
#'   set names at the label size, as with many sets, the bars give the
#'   matrix some of their height, down to a quarter of the plot. In a 520 px
#'   widget the names of 30 sets keep a readable size; for more sets, see
#'   `max_sets` in [upset_intersections()].
#' @param show_set_sizes Draw the per-set total bars. Without `set_sizes` the
#'   panel is left out either way.
#' @param show_counts Print each intersection size above its bar. The counts
#'   are drawn only when every one of them fits the width of its column.
#' @param dot_radius Matrix dot radius in pixels.
#' @param bar_color,empty_dot_color Fills for the bars and filled dots, and for
#'   dots not in the intersection. `NULL` uses the theme: its axis colour, a
#'   dark grey, for the bars, and a light grey between its grid and muted
#'   colours for the empty dots. With `color_by = "none"`, `bar_color` fills
#'   every bar and filled dot. With `"set"` or `"degree"`, it fills only the
#'   marks the mode leaves without a colour of their own.
#' @param y_label Axis label for the intersection bars.
#' @param theme Optional named list of theme overrides.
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
#' @param color_by How to colour the plot:
#'   * `"set"`, the default, gives each set a colour from the theme's
#'     categorical palette. The set-size bar, the filled dots in the set's row
#'     and the bar of the intersection that holds the set alone take it. Bars
#'     of two or more sets, and the lines between their dots, keep the bar
#'     colour. When one set or highlight colour has less than 3:1 contrast
#'     with the rows, every filled dot in a set or highlight colour takes a
#'     thin ring in the bar colour. When one has less than 3:1 with the
#'     background, every bar in a set or highlight colour takes a 1 px edge
#'     in the bar colour too. One faint colour edges them all, so no set looks
#'     picked out. Dots under 3 px in radius and bars under 4 px across or
#'     high get none, so their colour still shows.
#'   * `"degree"` colours each intersection bar by the number of sets it
#'     joins, light to dark on a light theme and dark to light on a dark one,
#'     with a legend titled "Number of sets". The set rows keep the bar colour.
#'   * `"none"` draws every mark in the bar colour, as earlier releases did.
#' @param set_colors Optional colours named by set, as a named character
#'   vector or list, such as `c(TP53 = "firebrick")`. They replace the palette
#'   colours of those sets with `color_by = "set"`; the other modes leave the
#'   set rows in the bar colour. A name that is no set is an error.
#' @param highlight Optional intersections to colour on top of any mode: their
#'   bar, their filled dots and the line between the dots. A list whose
#'   entries are each a character vector of set names, such as
#'   `list(c("TP53", "PIK3CA"))`, or a list with `sets` and a `color`, such as
#'   `list(list(sets = c("TP53", "PIK3CA"), color = "firebrick"))`. The order
#'   of the names does not count, and when two entries name the same
#'   intersection the later one wins. An entry with no colour takes the first
#'   palette colour that differs clearly from the colours already in the plot.
#'   A name that is no set is an error, and an intersection that is not in
#'   the data gives a warning.
#' @param legend_position Where the legend of `color_by = "degree"` goes:
#'   `"top"`, the default, `"right"`, `"bottom"` or `"none"`. At the top it
#'   sits on the line of the total in the corner when it fits there, and in a
#'   row of its own above the plot when it does not. The other modes draw no
#'   legend.
#' @param title,subtitle,caption Optional text around the plot, each a
#'   single string. The title goes at the top left in semibold, and the
#'   subtitle under it in a muted colour, on up to two lines. The caption goes
#'   at the bottom left in a smaller muted font, such as for the source of the
#'   data. The plot takes the height they leave, and the PNG and SVG exports
#'   keep them. `NULL` or `NA`, the default, draws none.
#' @return An `htmlwidget` object.
#' @examples
#' m <- matrix(c(TRUE, FALSE, FALSE, TRUE, TRUE, TRUE), nrow = 3, byrow = TRUE)
#' upset(data.frame(size = c(40, 25, 12)), sets = c("A", "B"), membership = m)
#' # The number of sets on the bars, and the A + B bar in red.
#' upset(data.frame(size = c(40, 25, 12)), sets = c("A", "B"), membership = m,
#'       color_by = "degree", highlight = list(list(sets = c("A", "B"),
#'                                                  color = "red")))
#' @export
upset <- function(data,
                  sets,
                  membership,
                  set_sizes = NULL,
                  total = NULL,
                  bar_fraction = 0.55,
                  show_set_sizes = TRUE,
                  dot_radius = 5,
                  bar_color = NULL,
                  empty_dot_color = NULL,
                  y_label = "intersection size",
                  theme = NULL,
                  width = NULL,
                  height = NULL,
                  element_id = NULL,
                  show_counts = TRUE,
                  color_by = "set",
                  set_colors = NULL,
                  highlight = NULL,
                  legend_position = "top",
                  title = NULL,
                  subtitle = NULL,
                  caption = NULL) {
  if (!is.data.frame(data)) {
    stop("`data` must be a data frame.", call. = FALSE)
  }
  show_counts <- bv_require_flag(show_counts, "show_counts")
  color_by <- bv_upset_color_by(color_by)
  legend_position <- bv_legend_position(legend_position)
  if (is.null(data$size)) {
    stop("`data` must contain a `size` column.", call. = FALSE)
  }
  bv_require_nonempty(nrow(data), "data")
  sets <- as.character(sets)
  if (length(sets) == 0L) {
    stop("`sets` must name at least one set.", call. = FALSE)
  }

  size <- bv_require_numeric(data$size, "size")
  bv_check_finite(size, "size")
  bv_upset_nonnegative(size, "size")

  m <- as.matrix(membership)
  if (nrow(m) != nrow(data)) {
    stop("`membership` must have one row per intersection.", call. = FALSE)
  }
  if (ncol(m) != length(sets)) {
    stop("`membership` must have one column per set.", call. = FALSE)
  }
  if (!is.logical(m) && !is.numeric(m)) {
    stop("`membership` has to be a logical or numeric matrix.", call. = FALSE)
  }
  # TRUE, or any number other than 0, marks a member (2 and 0.5 alike); a
  # missing value does not.
  m <- !is.na(m) & m != 0
  set_colors <- bv_upset_set_colors(set_colors, sets)
  highlight <- bv_upset_highlight(highlight, sets, m)

  meta <- list(
    sets = I(sets),
    # Row-major: the component indexes it as intersection * nSets + set.
    membership = I(as.integer(t(m)))
  )
  if (!is.null(set_sizes)) {
    if (length(set_sizes) != length(sets)) {
      stop("`set_sizes` must have one entry per set.", call. = FALSE)
    }
    set_sizes <- bv_require_numeric(set_sizes, "set_sizes")
    bv_upset_nonnegative(set_sizes, "set_sizes")
    meta$setSizes <- I(set_sizes)
  }
  if (!is.null(total)) meta$total <- as.numeric(total)[1]

  options <- list(
    barFraction = bar_fraction,
    showSetSizes = show_set_sizes,
    showCounts = show_counts,
    dotRadius = dot_radius,
    yLabel = y_label,
    colorBy = color_by,
    legendPosition = legend_position
  )
  if (!is.null(set_colors)) options$setColors <- set_colors
  if (!is.null(highlight)) options$highlight <- highlight
  if (!is.null(bar_color)) {
    options$barColor <- bv_colour(as.character(bar_color)[1])
  }
  if (!is.null(empty_dot_color)) {
    options$emptyDotColor <- bv_colour(as.character(empty_dot_color)[1])
  }
  if (!is.null(theme)) options$theme <- theme

  options <- bv_titles(options, title, subtitle, caption)
  plotomics_widget(
    "upset", list(size = size),
    meta = meta,
    options = options,
    width = width, height = height, element_id = element_id
  )
}

#' Exclusive set intersections from a membership matrix
#'
#' Counts the elements that belong to exactly each observed combination of sets.
#' Elements in no set are left out, since they have no column to sit in.
#'
#' @param m A logical matrix, elements x sets, with set names as column names.
#' @param max_n Keep only the `max_n` largest intersections, 40 by default:
#'   about as many as [upset()] draws with readable columns at its default
#'   size. A message says how many were left out. `NULL` keeps all.
#' @param max_sets Keep only the `max_sets` largest sets, in the order of
#'   their columns, and count the intersections over them alone: an element
#'   in a kept set and a set left out counts in the intersection of its kept
#'   sets, and an element in no kept set is left out. A tie in size keeps
#'   the earlier column. A message says how many sets were left out. `NULL`,
#'   the default, keeps every set. [upset()] keeps the set names readable
#'   for about 30 sets in a 520 px widget.
#' @return A list with `size` (integer vector), `membership` (logical matrix,
#'   intersections x sets), `sets`, `set_sizes` and `total`.
#' @examples
#' m <- cbind(A = c(TRUE, TRUE, FALSE), B = c(TRUE, FALSE, TRUE))
#' upset_intersections(m)
#' @export
upset_intersections <- function(m, max_n = 40, max_sets = NULL) {
  if (!is.null(max_n) &&
    (!is.numeric(max_n) || length(max_n) != 1L || is.na(max_n) ||
      max_n < 1 || max_n != floor(max_n))) {
    stop("`max_n` has to be NULL or a single positive whole number.",
      call. = FALSE
    )
  }
  if (!is.null(max_sets) &&
    (!is.numeric(max_sets) || length(max_sets) != 1L || is.na(max_sets) ||
      max_sets < 1 || max_sets != floor(max_sets))) {
    stop("`max_sets` has to be NULL or a single positive whole number.",
      call. = FALSE
    )
  }
  m <- as.matrix(m)
  if (is.null(colnames(m))) {
    stop("`m` must have column names naming the sets.", call. = FALSE)
  }
  storage.mode(m) <- "logical"
  m[is.na(m)] <- FALSE
  if (!is.null(max_sets) && ncol(m) > max_sets) {
    # The largest sets, in column order; order() keeps the earlier column
    # of a tie.
    keep <- sort(order(-colSums(m))[seq_len(max_sets)])
    message(sprintf(paste0(
      "Kept the %d largest of %d sets. Set `max_sets` to a larger number, ",
      "or to NULL, to keep more."
    ), as.integer(max_sets), ncol(m)))
    m <- m[, keep, drop = FALSE]
  }

  # One 0/1 key per element, pasted a column at a time: a vector call, where
  # a call for each row is slow on the 20,000 genes of a genome.
  keys <- do.call(paste0, lapply(seq_len(ncol(m)), function(j) {
    as.integer(m[, j])
  }))
  empty <- strrep("0", ncol(m))
  hit <- keys[keys != empty]
  if (length(hit) == 0L) {
    return(list(size = integer(0),
                membership = matrix(FALSE, 0, ncol(m),
                                    dimnames = list(NULL, colnames(m))),
                sets = colnames(m), set_sizes = colSums(m), total = nrow(m)))
  }
  tab <- sort(table(hit), decreasing = TRUE)
  if (!is.null(max_n) && length(tab) > max_n) {
    message(sprintf(paste0(
      "Kept the %d largest of %d intersections. Set `max_n` to a larger ",
      "number, or to NULL, to keep more."
    ), as.integer(max_n), length(tab)))
    tab <- utils::head(tab, max_n)
  }

  # Each intersection's row: that of the first element with its key.
  memb <- m[match(names(tab), keys), , drop = FALSE]
  dimnames(memb) <- list(NULL, colnames(m))

  list(size = as.integer(tab), membership = memb, sets = colnames(m),
       set_sizes = colSums(m), total = nrow(m))
}

#' Stop on sizes below 0
#'
#' Sizes count elements, so a size below 0 is an error in the data; drawn,
#' its bar would run down into the matrix.
#'
#' @param x A numeric vector of sizes.
#' @param name Argument name used in the error message.
#' @return `x`, invisibly.
#' @keywords internal
#' @noRd
bv_upset_nonnegative <- function(x, name) {
  negative <- sum(x < 0, na.rm = TRUE)
  if (negative > 0L) {
    stop(sprintf(
      "`%s` has to be 0 or more; found %d negative value(s).", name, negative
    ), call. = FALSE)
  }
  invisible(x)
}

#' Stop unless `color_by` is a mode the plot knows
#'
#' @param x The value given.
#' @return `x`.
#' @keywords internal
#' @noRd
bv_upset_color_by <- function(x) {
  if (!is.character(x) || length(x) != 1L || is.na(x) ||
    !(x %in% c("set", "degree", "none"))) {
    stop(
      "`color_by` has to be one of \"set\", \"degree\" or \"none\".",
      call. = FALSE
    )
  }
  x
}

#' Set colours by name, as the browser takes them
#'
#' Python stops with the same message on a name that is no set.
#'
#' @param x `NULL`, or a character vector or list of colours named by set.
#' @param sets The set names.
#' @return `NULL`, or a list of colours named by set.
#' @keywords internal
#' @noRd
bv_upset_set_colors <- function(x, sets) {
  if (is.null(x) || length(x) == 0L) {
    return(NULL)
  }
  keys <- names(x)
  values <- if (is.list(x)) x else as.list(x)
  single <- vapply(values, function(v) {
    (is.character(v) || is.factor(v)) && length(v) == 1L && !is.na(v)
  }, logical(1))
  if (is.null(keys) || anyNA(keys) || !all(nzchar(keys)) || !all(single)) {
    stop("`set_colors` has to be colours named by set.", call. = FALSE)
  }
  unknown <- setdiff(keys, sets[!is.na(sets)])
  if (length(unknown) > 0L) {
    stop(sprintf(
      "`set_colors` names no set: %s",
      paste(utils::head(unknown, 5), collapse = ", ")
    ), call. = FALSE)
  }
  values <- lapply(values, function(v) bv_colour(as.character(v)))
  names(values) <- keys
  values
}

#' Highlighted intersections, as the browser takes them
#'
#' Each entry becomes a list with its set names as `sets` and, when one is
#' given, its colour as `color`. A missing set name reads "NA", as the plot
#' prints it. Python stops and warns with the same messages.
#'
#' @param x `NULL`, or a list whose entries are each a character vector of
#'   set names, or a list with `sets` and an optional `color`.
#' @param sets The set names.
#' @param m The membership as a logical matrix, intersections x sets.
#' @return `NULL`, or a list of entries.
#' @keywords internal
#' @noRd
bv_upset_highlight <- function(x, sets, m) {
  if (is.null(x) || (is.list(x) && length(x) == 0L)) {
    return(NULL)
  }
  shape <- paste0(
    "`highlight` has to be a list whose entries are each set names, ",
    "or a list with `sets` and an optional `color`."
  )
  if (!is.list(x) || is.data.frame(x)) stop(shape, call. = FALSE)
  out <- lapply(x, function(entry) {
    color <- NULL
    if (is.list(entry)) {
      keys <- names(entry)
      if (is.null(keys) || !("sets" %in% keys) ||
        !all(keys %in% c("sets", "color"))) {
        stop(shape, call. = FALSE)
      }
      color <- entry$color
      entry <- entry$sets
    }
    if (is.factor(entry)) entry <- as.character(entry)
    if (!is.character(entry) || length(entry) == 0L || anyNA(entry)) {
      stop(shape, call. = FALSE)
    }
    if (length(color) == 1L && is.na(color)) color <- NULL
    if (!is.null(color) && (length(color) != 1L ||
      !(is.character(color) || is.factor(color)))) {
      stop(shape, call. = FALSE)
    }
    one <- list(sets = I(entry))
    if (!is.null(color)) one$color <- bv_colour(as.character(color))
    one
  })

  named <- ifelse(is.na(sets), "NA", sets)
  unknown <- setdiff(unlist(lapply(out, `[[`, "sets")), named)
  if (length(unknown) > 0L) {
    stop(sprintf(
      "`highlight` names no set: %s",
      paste(utils::head(unknown, 5), collapse = ", ")
    ), call. = FALSE)
  }
  key <- function(s) paste(sort(unique(s)), collapse = "\r")
  rows <- apply(m, 1L, function(r) key(named[r]))
  absent <- !vapply(out, function(h) key(h$sets) %in% rows, logical(1))
  if (any(absent)) {
    shown <- vapply(out[absent], function(h) paste(h$sets, collapse = " + "), "")
    warning(sprintf(
      "`highlight` names no intersection in the data: %s",
      paste(utils::head(shown, 5), collapse = ", ")
    ), call. = FALSE)
  }
  out
}

#' Shiny bindings for upset
#'
#' Output and render functions that put an [upset()] widget in a Shiny app or an
#' interactive R Markdown or Quarto document.
#'
#' @param output_id Output variable to read from.
#' @param width,height Element size, passed to
#'   [htmlwidgets::shinyWidgetOutput()].
#' @param expr An expression that generates an [upset()] widget.
#' @param env The environment in which to evaluate `expr`.
#' @param quoted Whether `expr` is already quoted. Defaults to `FALSE`.
#' @return `upsetOutput()` returns a Shiny output UI element; `renderUpset()`
#'   returns a Shiny render function.
#' @examples
#' if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
#'   sets <- list(A = c("x", "y", "z"), B = c("y", "z", "w"))
#'   # Elements x sets, with the set names as column names.
#'   elements <- unique(unlist(sets))
#'   m <- sapply(sets, function(s) elements %in% s)
#'   ix <- upset_intersections(m)
#'   ui <- shiny::fluidPage(upsetOutput("us"))
#'   server <- function(input, output) {
#'     output$us <- renderUpset({
#'       upset(data.frame(size = ix$size), sets = ix$sets,
#'             membership = ix$membership, set_sizes = ix$set_sizes,
#'             total = ix$total)
#'     })
#'   }
#'   shiny::shinyApp(ui, server)
#' }
#' @name upset-shiny
#' @export
upsetOutput <- function(output_id, width = "100%", height = "520px") {
  htmlwidgets::shinyWidgetOutput(output_id, "upset", width, height,
    package = "plotomics"
  )
}

#' @rdname upset-shiny
#' @export
renderUpset <- function(expr, env = parent.frame(), quoted = FALSE) {
  if (!quoted) {
    expr <- substitute(expr)
  }
  htmlwidgets::shinyRenderWidget(expr, upsetOutput, env, quoted = TRUE)
}
