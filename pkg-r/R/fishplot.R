#' Fish plot of clonal evolution
#'
#' `fishplot()` draws the clones of a tumour across time points, such as
#' diagnosis, remission and relapse, as nested shapes. The height of a clone
#' at a time point is its cell fraction: the percent of the cells that carry
#' its mutations, the cells of its descendants included. Each clone sits
#' inside its parent, so the shapes nest the way the clones descend from
#' each other, and between time points the heights change along a smooth
#' curve. A clone tree beside the shapes shows which clone descends from
#' which, and a legend names the clones. A clone can carry a short text,
#' such as the genes of its driver mutations, shown after its id in the tree
#' and in the tooltip.
#'
#' Hovering a clone, in the shapes, the tree or the legend, picks out the
#' clone and its descendants and fades the others, and the tooltip gives its
#' parent and its cell fraction at each time point. A click keeps the clone
#' picked out until a second click on it or a click on empty space. The
#' shapes are drawn on a canvas, and the time marks, the tree and the legend
#' are an SVG overlay.
#'
#' @param fractions A numeric matrix, or a data frame of numeric columns:
#'   one row per clone and one column per time point, each value the cell
#'   fraction of the clone at that time point in percent, from 0 to 100. A
#'   clone's fraction includes the cells of its descendants, so the children
#'   of a clone add up to no more than it at every time point, and the
#'   founding clone is usually 100. This is the clonal prevalence that a
#'   clonal deconvolution of the variant allele frequencies estimates, as a
#'   percent.
#' @param parents The parent of each clone, one per row of `fractions`: a
#'   clone id from `clones`, with `NA` or `""` for the founding clone. A
#'   numeric vector gives the row of the parent, counted from 1, with 0 or
#'   `NA` for the founding clone. There is one founding clone, and every
#'   other clone descends from it.
#' @param clones The id of each clone, one per row, each given once. It
#'   names the clone in the legend, the tree and the tooltip. Defaults to the
#'   row names of `fractions`, else `"1"`, `"2"` and on.
#' @param times The label of each time point, one per column. Defaults to
#'   the column names of `fractions`, else `"1"`, `"2"` and on.
#' @param time_values Optional numbers that place the time points along the
#'   axis, such as days from diagnosis: one per time point, finite and
#'   increasing. `NULL` (the default) spaces the time points evenly.
#' @param colors Optional colour of each clone, one per row. `NULL` takes the
#'   colours of `theme$categorical` in the order of the rows.
#' @param annotations Optional text for each clone, such as the genes of its
#'   driver mutations: a character vector with one entry per row, or a named
#'   one whose names are clone ids, where a clone left out has none. `NA` or
#'   `""` is none. The tree shows the text after the id of the clone, cut
#'   short with an ellipsis where the room ends, and the tooltip shows all
#'   of it.
#' @param show_tree Draw the clone tree beside the shapes: `TRUE` (the
#'   default) or `FALSE`. On a plot too narrow for it the tree is left out.
#' @param shape How the heights change between time points: `"spline"`
#'   (the default), along a smooth curve that is flat at each time point, or
#'   `"polygon"`, along straight lines.
#' @param pad_left The room before the first time point, where the clones
#'   present there come in, the founding clone first and each level of
#'   descendants a little later, as a share of the span from the first time
#'   point to the last: a single number of 0 or more, 0.25 by default. 0
#'   starts them at full height at the left edge.
#' @param legend_position Where the legend of the clones goes: `"right"`
#'   (the default), above the tree; `"top"` or `"bottom"`, in rows; or
#'   `"none"`.
#' @param legend_title,tree_title The title of the legend and of the clone
#'   tree, each a single string; `""` draws none.
#' @param time_label Optional title under the time point labels, a single
#'   string.
#' @param theme Optional named list of theme overrides (colors, fonts, ...),
#'   merged over the component defaults in the browser. `NULL` uses the
#'   default theme.
#'   Its `padding` entry is the space in px between the edge of the widget
#'   and the plot: one number for every side, or numbers named `top`,
#'   `right`, `bottom` and `left` in a list or vector. A side left out keeps
#'   the default of 10.
#'   Its `categorical` entry is an ordered palette: the colours go to the
#'   clones in the order of the rows, and names on the colours are not
#'   matched to them.
#' @inheritParams hic
#' @return An `htmlwidget` object.
#' @examples
#' # AML1, a relapsed acute myeloid leukaemia (Ding et al. 2012), with the
#' # clones that clonevol finds in its primary tumour and its relapse: the
#' # cell fraction of each clone in percent, and the genes of the driver
#' # mutations of clones 1 and 5 in clonevol's data(aml1).
#' fractions <- rbind(
#'   "1" = c(primary = 100, relapse = 100),
#'   "2" = c(51.917, 0),
#'   "3" = c(37.319, 96.725),
#'   "4" = c(7.357, 95.758),
#'   "5" = c(0, 93.004)
#' )
#' fishplot(fractions,
#'   parents = c(NA, "1", "1", "3", "4"),
#'   annotations = c("1" = "SMC3, PTPRT", "5" = "MYO18B, ETV6"),
#'   title = "Clonal evolution of a relapsed leukaemia",
#'   subtitle = "AML1, primary tumour and relapse, five clones"
#' )
#'
#' # The same clones with the row of each parent, 0 for the founding clone,
#' # and straight lines between the time points.
#' fishplot(fractions,
#'   parents = c(0, 1, 1, 3, 4), shape = "polygon", show_tree = FALSE,
#'   time_label = "sample",
#'   title = "Clones of AML1 at diagnosis and relapse",
#'   subtitle = "AML1, five clones from clonevol, straight lines between samples"
#' )
#' @export
fishplot <- function(fractions,
                     parents,
                     clones = NULL,
                     times = NULL,
                     time_values = NULL,
                     colors = NULL,
                     annotations = NULL,
                     show_tree = TRUE,
                     shape = c("spline", "polygon"),
                     pad_left = 0.25,
                     legend_position = c("right", "top", "bottom", "none"),
                     legend_title = "clone",
                     tree_title = "clone tree",
                     time_label = NULL,
                     theme = NULL,
                     width = NULL,
                     height = NULL,
                     element_id = NULL,
                     title = NULL,
                     subtitle = NULL,
                     caption = NULL) {
  shape <- match.arg(shape)
  legend_position <- match.arg(legend_position)
  m <- fishplot_matrix(fractions)
  n <- nrow(m)
  nt <- ncol(m)
  if (is.null(clones)) {
    clones <- if (is.null(rownames(m))) as.character(seq_len(n)) else rownames(m)
  }
  clones <- fishplot_ids(clones, n)
  if (is.null(times)) {
    times <- if (is.null(colnames(m))) as.character(seq_len(nt)) else colnames(m)
  }
  if (length(times) != nt || anyNA(times)) {
    stop(sprintf(paste0(
      "`times` has %d entries; it has to have one label per column of ",
      "`fractions` (%d)."
    ), length(times), nt), call. = FALSE)
  }
  times <- as.character(times)
  up <- fishplot_parents(parents, clones)
  fishplot_check_nesting(m, up, clones, times)

  meta <- list(times = times)
  if (!is.null(time_values)) {
    if (!is.numeric(time_values) || length(time_values) != nt ||
      !all(is.finite(time_values)) || any(diff(time_values) <= 0)) {
      stop(sprintf(paste0(
        "`time_values` has to hold %d finite numbers, one per time point, ",
        "in increasing order."
      ), nt), call. = FALSE)
    }
    meta$timeValues <- as.numeric(unname(time_values))
  }
  columns <- list(
    clone = clones,
    parent = ifelse(is.na(up), "", clones[up]),
    # Clone by clone, one value per time point.
    fraction = as.vector(t(m))
  )
  if (!is.null(colors)) {
    if (length(colors) != n || anyNA(colors)) {
      stop(sprintf(
        "`colors` has %d entries; it has to have one colour per clone (%d).",
        length(colors), n
      ), call. = FALSE)
    }
    columns$color <- bv_colour(as.character(unname(colors)))
  }
  if (!is.null(annotations)) {
    columns$annotation <- fishplot_annotations(annotations, clones)
  }

  if (!is.numeric(pad_left) || length(pad_left) != 1L ||
    !is.finite(pad_left) || pad_left < 0) {
    stop("`pad_left` has to be a single number of 0 or more.", call. = FALSE)
  }
  options <- list(
    showTree = bv_require_flag(show_tree, "show_tree"),
    shape = shape,
    padLeft = as.numeric(pad_left),
    legendPosition = legend_position,
    legendTitle = fishplot_text(legend_title, "legend_title"),
    treeTitle = fishplot_text(tree_title, "tree_title")
  )
  if (!is.null(time_label)) {
    options$timeLabel <- fishplot_text(time_label, "time_label")
  }
  if (!is.null(theme)) options$theme <- theme

  options <- bv_titles(options, title, subtitle, caption)
  plotomics_widget(
    "fishplot", columns,
    meta = meta,
    options = options,
    width = width, height = height, element_id = element_id,
    array_meta = c("times", "timeValues")
  )
}

#' The cell fractions as a numeric matrix, or a clear error
#' @noRd
fishplot_matrix <- function(fractions) {
  if (is.data.frame(fractions)) {
    ok <- vapply(fractions, function(v) is.numeric(v) || is.logical(v),
                 logical(1))
    if (!all(ok)) {
      stop(paste0(
        "`fractions` has to be numeric: one row per clone, one column per ",
        "time point."
      ), call. = FALSE)
    }
    fractions <- as.matrix(fractions)
  }
  if (!is.matrix(fractions) || !(is.numeric(fractions) ||
    is.logical(fractions))) {
    stop(paste0(
      "`fractions` has to be a numeric matrix: one row per clone, one ",
      "column per time point."
    ), call. = FALSE)
  }
  if (nrow(fractions) == 0L || ncol(fractions) == 0L) {
    stop("`fractions` needs at least one clone and one time point.",
      call. = FALSE
    )
  }
  storage.mode(fractions) <- "double"
  bad <- sum(!is.finite(fractions) | fractions < 0 | fractions > 100)
  if (bad > 0L) {
    stop(sprintf(paste0(
      "`fractions` has to hold numbers from 0 to 100, the percent of cells ",
      "in each clone; %d value(s) are missing or outside that range."
    ), bad), call. = FALSE)
  }
  fractions
}

#' Clone ids, one per clone and each once, or a clear error
#' @noRd
fishplot_ids <- function(clones, n) {
  if (length(clones) != n) {
    stop(sprintf(paste0(
      "`clones` has %d entries; it has to have one id per row of ",
      "`fractions` (%d)."
    ), length(clones), n), call. = FALSE)
  }
  clones <- as.character(unname(clones))
  if (anyNA(clones) || any(clones == "")) {
    stop("`clones` has a missing or empty id.", call. = FALSE)
  }
  dup <- unique(clones[duplicated(clones)])
  if (length(dup) > 0L) {
    stop(sprintf(
      "`clones` has to name each clone once; repeated: %s.",
      paste(dup, collapse = ", ")
    ), call. = FALSE)
  }
  clones
}

#' The text of each clone, NA for none, or a clear error
#'
#' Takes one entry per clone in the order of the rows, or entries named by
#' clone id.
#' @noRd
fishplot_annotations <- function(annotations, clones) {
  n <- length(clones)
  nm <- names(annotations)
  if (!is.atomic(annotations)) {
    stop(paste0(
      "`annotations` has to be a vector of text: one entry per clone, or ",
      "entries named by clone id."
    ), call. = FALSE)
  }
  text <- as.character(annotations)
  if (!is.null(nm) && all(!is.na(nm) & nm != "")) {
    unknown <- unique(nm[!(nm %in% clones)])
    if (length(unknown) > 0L) {
      stop(sprintf(
        "`annotations` names %s, not among `clones`.",
        paste(unknown, collapse = ", ")
      ), call. = FALSE)
    }
    twice <- unique(nm[duplicated(nm)])
    if (length(twice) > 0L) {
      stop(sprintf(
        "`annotations` names clone(s) %s more than once.",
        paste(twice, collapse = ", ")
      ), call. = FALSE)
    }
    out <- rep(NA_character_, n)
    out[match(nm, clones)] <- text
  } else {
    if (length(text) != n) {
      stop(sprintf(paste0(
        "`annotations` has %d entries; it has to have one per clone (%d), ",
        "or names that are clone ids."
      ), length(text), n), call. = FALSE)
    }
    out <- text
  }
  out[!is.na(out) & trimws(out) == ""] <- NA_character_
  out
}

#' The row of each clone's parent, NA for the founding clone
#'
#' Checks that there is one founding clone, that every parent is a clone,
#' and that every clone descends from the founding clone.
#' @noRd
fishplot_parents <- function(parents, clones) {
  n <- length(clones)
  if (is.factor(parents)) parents <- as.character(parents)
  if (length(parents) != n) {
    stop(sprintf(
      "`parents` has %d entries; it has to have one per clone (%d).",
      length(parents), n
    ), call. = FALSE)
  }
  parents <- unname(parents)
  if (is.numeric(parents)) {
    # NA is the founding clone, as 0 is.
    ok <- is.na(parents) |
      (parents == round(parents) & parents >= 0 & parents <= n)
    if (!all(ok)) {
      stop(sprintf(paste0(
        "a number in `parents` is the row of the parent, from 1 to %d, or 0 ",
        "or NA for the founding clone; got %s."
      ), n, paste(parents[!ok], collapse = ", ")), call. = FALSE)
    }
    up <- as.integer(parents)
    up[is.na(up) | up == 0L] <- NA_integer_
  } else {
    p <- as.character(parents)
    root <- is.na(p) | p == ""
    up <- match(p, clones)
    unknown <- unique(p[!root & is.na(up)])
    if (length(unknown) > 0L) {
      stop(sprintf(
        "the parent(s) %s are not among `clones`.",
        paste(unknown, collapse = ", ")
      ), call. = FALSE)
    }
    up[root] <- NA_integer_
  }
  roots <- sum(is.na(up))
  if (roots != 1L) {
    stop(sprintf(paste0(
      "`parents` has to name one founding clone, with a parent of NA, \"\" ",
      "or 0; it names %d."
    ), roots), call. = FALSE)
  }
  self <- which(!is.na(up) & up == seq_len(n))
  if (length(self) > 0L) {
    stop(sprintf(
      "clone %s is its own parent.", clones[self[[1]]]
    ), call. = FALSE)
  }
  # Walk up from every clone at once: after n steps each chain that reaches
  # the founding clone has ended.
  at <- up
  for (step in seq_len(n)) {
    if (all(is.na(at))) break
    at <- up[at]
  }
  lost <- which(!is.na(at))
  if (length(lost) > 0L) {
    stop(sprintf(paste0(
      "clone(s) %s do not descend from the founding clone: their parents ",
      "go round in a cycle."
    ), paste(clones[lost], collapse = ", ")), call. = FALSE)
  }
  up
}

#' Stop when the children of a clone add up to more than it
#'
#' A clone's fraction holds the cells of its descendants, so at each time
#' point its children fit inside it.
#' @noRd
fishplot_check_nesting <- function(m, up, clones, times) {
  has_parent <- which(!is.na(up))
  if (length(has_parent) == 0L) return(invisible(NULL))
  sums <- rowsum(m[has_parent, , drop = FALSE], up[has_parent],
                 reorder = TRUE)
  parent_rows <- as.integer(rownames(sums))
  over <- sums - m[parent_rows, , drop = FALSE] > 1e-6
  if (!any(over)) return(invisible(NULL))
  hit <- which(over, arr.ind = TRUE)[1, ]
  p <- parent_rows[[hit[["row"]]]]
  t <- hit[["col"]]
  kids <- clones[which(!is.na(up) & up == p)]
  stop(sprintf(paste0(
    "at time point %s the children of clone %s (%s) add up to %s%%, more ",
    "than its %s%%. A clone's fraction holds the cells of its ",
    "descendants, so its children fit inside it."
  ), times[[t]], clones[[p]], paste(kids, collapse = ", "),
  format(sums[hit[["row"]], t], digits = 6), format(m[p, t], digits = 6)),
  call. = FALSE)
}

#' A single string, or a clear error
#' @noRd
fishplot_text <- function(x, name) {
  if (!is.character(x) || length(x) != 1L || is.na(x)) {
    stop(sprintf("`%s` has to be a single string.", name), call. = FALSE)
  }
  x
}

#' Shiny bindings for fishplot
#'
#' Output and render functions that put a [fishplot()] widget in a Shiny
#' app or an interactive R Markdown or Quarto document.
#'
#' @param output_id Output variable to read from.
#' @param width,height Element size, passed to
#'   [htmlwidgets::shinyWidgetOutput()].
#' @param expr An expression that generates a [fishplot()] widget.
#' @param env The environment in which to evaluate `expr`.
#' @param quoted Whether `expr` is already quoted. Defaults to `FALSE`.
#' @return `fishplotOutput()` returns a Shiny output UI element;
#'   `renderFishplot()` returns a Shiny render function.
#' @examples
#' if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
#'   fractions <- rbind(c(100, 100), c(40, 90), c(10, 0))
#'   ui <- shiny::fluidPage(fishplotOutput("fish"))
#'   server <- function(input, output) {
#'     output$fish <- renderFishplot({
#'       fishplot(fractions, parents = c(0, 1, 1))
#'     })
#'   }
#'   shiny::shinyApp(ui, server)
#' }
#' @name fishplot-shiny
#' @export
fishplotOutput <- function(output_id, width = "100%", height = "480px") {
  htmlwidgets::shinyWidgetOutput(output_id, "fishplot", width, height,
    package = "plotomics"
  )
}

#' @rdname fishplot-shiny
#' @export
renderFishplot <- function(expr, env = parent.frame(), quoted = FALSE) {
  if (!quoted) {
    expr <- substitute(expr)
  }
  htmlwidgets::shinyRenderWidget(expr, fishplotOutput, env, quoted = TRUE)
}
