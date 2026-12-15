#' Link plots so a selection or hover in one shows in the others
#'
#' `link_plots()` puts plots in one link group. A lasso or click selection in
#' one plot then selects the same marks in the others: the selected marks keep
#' their colours and the rest fade. The mark under the pointer in one plot is
#' outlined in the others. With `"view"` in `channels`, a pan or zoom in one
#' [embedding()] moves the other embeddings of the group, for two embeddings of
#' the same coordinates.
#'
#' Plots match their marks by key. A plot names each mark by its `link_key`
#' column, else by its `label` column, else by its row number. A heatmap names
#' its rows by their row names, and a network its nodes by their `id`. A click
#' on a node of a network selects it, and the node of a key selected in
#' another plot keeps its colour while the rest of the graph fades. Give
#' `link_key` to each plot, or `by` here, when the plots name their marks in
#' different ways, such as cell barcodes in an embedding and a spatial map
#' whose rows are in another order.
#'
#' @section Linked plots in Shiny, R Markdown and Quarto:
#' The linked plots print one under the other, in the RStudio Viewer, R
#' Markdown and Quarto. `[[i]]` gives back the i-th plot, to place it in a
#' custom layout. In a Shiny app each plot sits in its own output: give
#' each plot the same `link_group` (or pass each through `link_plots()` with
#' the same `group`), and they link in the browser. A selection that a plot
#' takes from the group goes to `input$<output_id>_selected` as its own does.
#'
#' @param ... Plots made by [embedding()], [spatial()], [volcano()],
#'   [bioheatmap()] or [network()].
#' @param group Name of the link group. `NULL` (the default) makes a new name.
#'   Plots with the same group link, also when they come from separate calls.
#' @param channels What the plots share: `"select"` (the selection),
#'   `"hover"` (the mark under the pointer) and `"view"` (pan and zoom).
#' @param by Optional list with one entry per plot, giving the keys that match
#'   marks across the plots. For an embedding, spatial map or volcano: a
#'   vector with one key per row of its data, such as the cell barcodes. For a
#'   network: one key per node. For a heatmap: `"row"` or `"column"`. A `NULL`
#'   entry keeps the keys the plot has.
#' @return The plots in a tag list that prints them together, or, given one
#'   plot, that plot.
#' @example man-roxygen/ex-cells.R
#' @examples
#'
#' set.seed(1)
#' cells <- generate_cells(2000)
#' umap <- data.frame(
#'   x = cells$x,
#'   y = cells$y,
#'   color = cells$cell_type,
#'   label = cells$barcode
#' )
#' # The same cells in a section of the cortex, in um: each type at its depth
#' # under the surface. The rows are in another order, and the barcodes in
#' # `label` match each cell across the two plots.
#' section <- data.frame(
#'   x = runif(2000, 0, 1500),
#'   y = 2400 * cells$depth,
#'   color = cells$cell_type,
#'   label = cells$barcode
#' )[sample(2000), ]
#' link_plots(
#'   embedding(umap,
#'     title = "Cell types",
#'     subtitle = "generated data, 2,000 cells in 12 types"
#'   ),
#'   spatial(section,
#'     spot_diameter = 15,
#'     title = "The same cells in the tissue",
#'     subtitle = "generated data, surface of the cortex at the top"
#'   )
#' )
#'
#' # The same cells coloured two ways: a zoom in one moves the other.
#' link_plots(
#'   embedding(umap,
#'     title = "Cell types",
#'     subtitle = "generated data, 2,000 cells in 12 types"
#'   ),
#'   embedding(transform(umap, color = cells$MBP),
#'     title = "MBP expression",
#'     subtitle = "generated data, log-normalised counts"
#'   ),
#'   channels = c("select", "hover", "view")
#' )
#' @export
link_plots <- function(..., group = NULL,
                       channels = c("select", "hover"), by = NULL) {
  plots <- list(...)
  if (length(plots) == 0L) {
    stop("`link_plots()` has to be given one or more plots.", call. = FALSE)
  }
  for (i in seq_along(plots)) {
    if (!bv_linkable(plots[[i]])) {
      stop(sprintf(
        paste0(
          "`link_plots()` takes plots made by embedding(), spatial(), ",
          "volcano(), bioheatmap() and network(); argument %d is a <%s>."
        ),
        i, class(plots[[i]])[1]
      ), call. = FALSE)
    }
  }
  group <- if (is.null(group)) bv_new_link_group() else
    bv_link_group(group, "group")
  channels <- bv_link_channels(channels)
  if (!is.null(by)) {
    if (!is.list(by) || length(by) != length(plots)) {
      stop(sprintf(
        "`by` has to be a list with one entry per plot: %d plots, %d entries.",
        length(plots), if (is.list(by)) length(by) else 1L
      ), call. = FALSE)
    }
  }

  for (i in seq_along(plots)) {
    w <- plots[[i]]
    w$x$options$linkGroup <- group
    w$x$options$linkChannels <- I(channels)
    keys <- if (is.null(by)) NULL else by[[i]]
    if (!is.null(keys)) {
      w <- bv_set_link_keys(w, keys, sprintf("by[[%d]]", i))
    }
    plots[[i]] <- w
  }
  if (length(plots) == 1L) {
    return(plots[[1L]])
  }
  linked <- htmltools::browsable(do.call(htmltools::tagList, plots))
  class(linked) <- c("plotomics_linked", class(linked))
  linked
}

# Linked plots open in the viewer only in an interactive session, as a single
# htmlwidget does. The print method of a browsable tag list opens a browser
# from Rscript and R CMD check as well.
#' @export
print.plotomics_linked <- function(x, ..., view = interactive()) {
  if (isTRUE(view)) {
    htmltools::html_print(x)
  }
  invisible(x)
}

#' Whether a widget is a plot that links
#'
#' @param w Any value.
#' @return `TRUE` for an embedding, spatial, volcano, heatmap or network
#'   widget.
#' @keywords internal
#' @noRd
bv_linkable <- function(w) {
  inherits(w, "htmlwidget") &&
    class(w)[1] %in% c("embedding", "spatial", "volcano", "heatmap", "network")
}

link_state <- new.env(parent = emptyenv())
link_state$count <- 0L

#' A link group name no other group of the session has
#'
#' @return The name, as text.
#' @keywords internal
#' @noRd
bv_new_link_group <- function() {
  link_state$count <- link_state$count + 1L
  sprintf("plotomics-r%d-%d", Sys.getpid(), link_state$count)
}

#' Check a link group name
#'
#' @param group The value given: `NULL`, or one string that is not empty.
#' @param name Argument name used in the error message.
#' @return `group`.
#' @keywords internal
#' @noRd
bv_link_group <- function(group, name = "link_group") {
  if (is.null(group)) {
    return(NULL)
  }
  if (!is.character(group) || length(group) != 1L || is.na(group) ||
        !nzchar(group)) {
    stop(sprintf(
      "`%s` has to be a single string that is not empty, or NULL.", name
    ), call. = FALSE)
  }
  group
}

#' Check the channels of a link group
#'
#' @param channels A character vector naming one or more channels.
#' @return The channels, each once, in the order given.
#' @keywords internal
#' @noRd
bv_link_channels <- function(channels) {
  known <- c("select", "hover", "view")
  if (!is.character(channels) || length(channels) == 0L ||
        anyNA(channels) || !all(channels %in% known)) {
    stop(
      "`channels` has to name one or more of \"select\", \"hover\" and \"view\".",
      call. = FALSE
    )
  }
  unique(channels)
}

#' The link keys of the rows, from the column `link_key` names
#'
#' @param data The data frame of the plot.
#' @param link_key `NULL`, or the name of a column of `data`.
#' @return `NULL`, or the keys as text, `NA` for a row with no key.
#' @keywords internal
#' @noRd
bv_link_key_column <- function(data, link_key) {
  if (is.null(link_key)) {
    return(NULL)
  }
  if (!is.character(link_key) || length(link_key) != 1L || is.na(link_key)) {
    stop("`link_key` has to be the name of a column of `data`, or NULL.",
      call. = FALSE
    )
  }
  if (!link_key %in% names(data)) {
    stop(sprintf(
      "`link_key` names the column `%s`, which `data` does not have.", link_key
    ), call. = FALSE)
  }
  as.character(data[[link_key]])
}

#' Check the link key of a heatmap
#'
#' @param link_key `NULL`, `"row"` or `"column"`.
#' @return `link_key`.
#' @keywords internal
#' @noRd
bv_heatmap_link_key <- function(link_key, name = "link_key") {
  if (is.null(link_key)) {
    return(NULL)
  }
  if (!is.character(link_key) || length(link_key) != 1L || is.na(link_key) ||
        !link_key %in% c("row", "column")) {
    stop(sprintf(
      "`%s` has to be \"row\" or \"column\", or NULL.", name
    ), call. = FALSE)
  }
  link_key
}

#' Set the link keys of a widget
#'
#' @param w An embedding, spatial, volcano, heatmap or network widget.
#' @param keys For a heatmap `"row"` or `"column"`, else one key per row.
#' @param name Name used in the error message.
#' @return The widget.
#' @keywords internal
#' @noRd
bv_set_link_keys <- function(w, keys, name) {
  if (class(w)[1] == "heatmap") {
    w$x$options$linkKey <- bv_heatmap_link_key(keys, name)
    return(w)
  }
  n <- if (class(w)[1] == "network") {
    length(w$x$data$columns$id)
  } else {
    length(w$x$data$columns$x)
  }
  if (!is.atomic(keys) || length(keys) != n) {
    stop(sprintf(
      "`%s` has to give one key per row of the plot's data: %d rows, %d keys.",
      name, n, length(keys)
    ), call. = FALSE)
  }
  w$x$data$columns$key <- as.character(keys)
  w$x$options$linkKey <- "key"
  w
}
