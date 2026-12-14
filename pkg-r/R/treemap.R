#' Gene / pathway treemap
#'
#' `treemap()` draws a hierarchical treemap of gene-set or pathway composition.
#' [d3-hierarchy](https://github.com/d3/d3-hierarchy) builds the hierarchy from
#' a flat edge list (`stratify` and `treemap`), and the tiles are drawn on a
#' canvas, so thousands of leaves stay interactive. Tile labels and a drill-down
#' breadcrumb are a vector overlay. Every group is set off by a gap, and named in
#' a header strip when its tile has room. Tiles have 1 px borders in the
#' background colour, and every label is dark or white, whichever reads on its
#' tile. The tooltip gives a tile's value and its share of its parent and of the
#' total. Click a tile to zoom one level down, and click the breadcrumb to zoom
#' back out.
#'
#' @param data A data frame describing a tree as an edge list. Required columns:
#'   `id` (unique node id) and `parent` (id of the parent, `NA` or `""` for a
#'   row with no parent). One row with no parent is the root; several are the
#'   top-level groups under a root named by `root_label`. A numeric `value`
#'   column supplies leaf weights. A group's size is the sum of its leaves; a
#'   value given on an internal node is ignored, and a leaf value below 0 draws
#'   no tile, with a warning. Without a `value` column every leaf weighs 1, so
#'   tiles show leaf counts. An optional `label` column supplies display names.
#' @param tile Tiling algorithm: `"squarify"` (golden-ratio rectangles) or
#'   `"binary"` (balanced binary partition).
#' @param padding_inner Padding between sibling tiles, in pixels. It shows the
#'   background, so the default of 1 draws a 1 px border between tiles. In a
#'   group whose tiles are so small that these borders would cover more than a
#'   third of it, the tiles are drawn edge to edge, so a group of thousands of
#'   tiles shows its colour, not the background.
#' @param color_by Color the tiles by `"parent"` (their top-level group) or by
#'   `"value"` (a sequential or diverging ramp). With `"parent"`, the header
#'   strip of a group right under the root takes the group's palette colour,
#'   and the groups and tiles inside take tints of it, mixed toward the
#'   background a step further each level down, so the levels read as layers.
#' @param colormap Ramp used when `color_by = "value"`: `"viridis"`, `"rdbu"`,
#'   `"ltc"` (an earthy teal to sand to rust sequential ramp) or `"ltcdiv"`
#'   (its diverging counterpart, neutral cream at the midpoint). The ramp
#'   runs from the smallest leaf value in view to the largest, so a
#'   diverging ramp has its midpoint halfway between the two.
#' @param label_min_size Minimum tile side (px) before a label is drawn, at
#'   the default font size. It grows with `theme$fontSize`.
#' @param theme Optional named list of theme overrides (colors, fonts, ...),
#'   merged over the component defaults in the browser. `NULL` uses the default
#'   theme.
#'   Its `padding` entry is the space in px between the edge of the widget and
#'   the plot: one number for every side, or numbers named `top`, `right`,
#'   `bottom` and `left` in a list or vector. A side left out keeps the default
#'   of 10.
#'   Its `categorical` entry is an ordered palette: the colours go to the
#'   top-level branches in the order of their rows in `data`, whatever their
#'   size, and names on the colours are not matched to them.
#'   A colour given as a CSS custom property, such as
#'   `background = "var(--bg)"`, takes the value the page gives it when the plot
#'   draws. When the page later changes the property, the parts drawn on a
#'   canvas keep the old colour until the plot draws again. To update them,
#'   resize the widget or render it again.
#' @param width,height Widget dimensions (any valid CSS size).
#' @param element_id Optional explicit DOM id.
#' @param root_label Name of the root that holds the rows with no parent when
#'   there are several of them. A tree with one such row keeps it as its root,
#'   with its own name.
#' @param title,subtitle,caption Optional text around the plot, each a
#'   single string. The title goes at the top left in semibold, and the
#'   subtitle under it in a muted colour, on up to two lines. The caption goes
#'   at the bottom left in a smaller muted font, such as for the source of the
#'   data. The plot takes the height they leave, and the PNG and SVG exports
#'   keep them. `NULL` or `NA`, the default, draws none.
#' @return An `htmlwidget` object.
#' @examples
#' df <- data.frame(
#'   id = c("root", "P1", "P2", "g1", "g2", "g3"),
#'   parent = c(NA, "root", "root", "P1", "P1", "P2"),
#'   value = c(0, 0, 0, 3, 5, 2),
#'   label = c("All", "Pathway 1", "Pathway 2", "Gene 1", "Gene 2", "Gene 3")
#' )
#' treemap(df)
#' # Several rows with no parent go under one root, named by `root_label`.
#' tops <- df[df$id != "root", ]
#' tops$parent[tops$parent == "root"] <- NA
#' treemap(tops, root_label = "Pathways")
#' @export
treemap <- function(data,
                    tile = c("squarify", "binary"),
                    padding_inner = 1,
                    color_by = c("parent", "value"),
                    colormap = c("viridis", "rdbu", "ltc", "ltcdiv"),
                    label_min_size = 32,
                    theme = NULL,
                    width = NULL,
                    height = NULL,
                    element_id = NULL,
                    root_label = "All",
                    title = NULL,
                    subtitle = NULL,
                    caption = NULL) {
  if (!is.data.frame(data)) {
    stop("`data` must be a data frame.", call. = FALSE)
  }
  if (!all(c("id", "parent") %in% names(data))) {
    stop("`data` must contain columns `id` and `parent`.", call. = FALSE)
  }
  if (!is.character(root_label) || length(root_label) != 1L ||
    is.na(root_label)) {
    stop("`root_label` has to be a single string.", call. = FALSE)
  }
  tile <- match.arg(tile)
  color_by <- match.arg(color_by)
  colormap <- match.arg(colormap)
  bv_require_nonempty(nrow(data), "data")

  id <- as.character(data$id)
  # `parent` NAs (and the literal "NA") mark the root; send them as empty
  # strings so JSON encodes a plain string column and the R wrapper agrees with
  # the JS side and Python, which both treat "" / "NA" as the root.
  parent <- as.character(data$parent)
  parent[is.na(parent) | parent == "NA"] <- ""

  # Structural integrity: a row with no parent, unique ids, resolvable
  # parents. Several rows with no parent go under one root in the browser.
  dup <- unique(id[duplicated(id)])
  if (length(dup) > 0L) {
    stop(sprintf("duplicate node id(s): %s", paste(dup, collapse = ", ")),
      call. = FALSE
    )
  }
  if (!any(parent == "")) {
    stop(paste0(
      "treemap needs a root: at least one row whose `parent` is NA or \"\"."
    ), call. = FALSE)
  }
  nonroot <- parent[parent != ""]
  missing_parents <- unique(nonroot[!(nonroot %in% id)])
  if (length(missing_parents) > 0L) {
    stop(sprintf(
      "parent(s) not found among ids: %s",
      paste(missing_parents, collapse = ", ")
    ), call. = FALSE)
  }

  # Every node has to reach the root by following parents; a self-parent or a
  # cycle disjoint from the root passes the checks above but crashes d3.stratify.
  up <- match(parent, id)
  up[parent == ""] <- NA_integer_
  # Every chain at once, as a vector: each step jumps twice as far up as the
  # last, so after k steps a chain of fewer than 2^k links has ended. A chain
  # still going after as many links as there are rows is in a cycle, or
  # leads into one.
  jump <- up
  for (step in seq_len(ceiling(log2(length(id) + 1)))) {
    if (all(is.na(jump))) break
    jump <- jump[jump]
  }
  if (any(!is.na(jump))) {
    # Name the cycle. Each chain is walked once: a node is marked while its
    # chain is followed, and done once the chain reaches the root, so a later
    # chain stops at it.
    state <- integer(length(id)) # 0 not seen, 1 on the path, 2 reaches the root
    path <- integer(length(id))
    for (start in seq_along(id)) {
      len <- 0L
      cur <- start
      while (!is.na(cur) && state[cur] != 2L) {
        if (state[cur] == 1L) {
          stop(sprintf(
            "treemap has a cycle in the parent chain (at '%s')", id[cur]
          ), call. = FALSE)
        }
        state[cur] <- 1L
        len <- len + 1L
        path[len] <- cur
        cur <- up[cur]
      }
      state[path[seq_len(len)]] <- 2L
    }
  }

  columns <- list(
    id = id,
    parent = parent
  )
  # Without a value column the browser weighs every leaf as 1.
  if (!is.null(data$value)) {
    value <- bv_require_numeric(data$value, "value")
    bv_check_finite(value, "value")
    # A tile shows a share of its group, so a leaf below 0 draws no tile.
    below <- sum(value < 0 & !(id %in% parent), na.rm = TRUE)
    if (below > 0L) {
      warning(sprintf(
        "`value` has %d leaf value(s) below 0; they draw no tile.", below
      ), call. = FALSE)
    }
    columns$value <- value
  }

  meta <- list()
  if (!is.null(data$label)) {
    meta$labels <- as.character(data$label)
  }

  options <- list(
    tile = tile,
    paddingInner = padding_inner,
    colorBy = color_by,
    colormap = colormap,
    labelMinSize = label_min_size,
    rootLabel = root_label
  )
  if (!is.null(theme)) options$theme <- theme

  options <- bv_titles(options, title, subtitle, caption)
  plotomics_widget(
    "treemap", columns,
    meta = meta,
    options = options,
    width = width, height = height, element_id = element_id,
    array_meta = "labels"
  )
}

#' Shiny bindings for treemap
#'
#' Output and render functions that put a [treemap()] widget in a Shiny app or
#' an interactive R Markdown or Quarto document.
#'
#' @param output_id Output variable to read from.
#' @param width,height Element size, passed to
#'   [htmlwidgets::shinyWidgetOutput()].
#' @param expr An expression that generates a [treemap()] widget.
#' @param env The environment in which to evaluate `expr`.
#' @param quoted Whether `expr` is already quoted. Defaults to `FALSE`.
#' @return `treemapOutput()` returns a Shiny output UI element;
#'   `renderTreemap()` returns a Shiny render function.
#' @examples
#' if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
#'   ui <- shiny::fluidPage(treemapOutput("tm"))
#'   server <- function(input, output) {
#'     output$tm <- renderTreemap({
#'       treemap(data.frame(
#'         id = c("root", "A", "B"),
#'         parent = c(NA, "root", "root"),
#'         value = c(0, 3, 7)
#'       ))
#'     })
#'   }
#'   shiny::shinyApp(ui, server)
#' }
#' @name treemap-shiny
#' @export
treemapOutput <- function(output_id, width = "100%", height = "480px") {
  htmlwidgets::shinyWidgetOutput(output_id, "treemap", width, height,
    package = "plotomics"
  )
}

#' @rdname treemap-shiny
#' @export
renderTreemap <- function(expr, env = parent.frame(), quoted = FALSE) {
  if (!quoted) {
    expr <- substitute(expr)
  }
  htmlwidgets::shinyRenderWidget(expr, treemapOutput, env, quoted = TRUE)
}
