#' Network graph
#'
#' `network()` draws a node-link diagram of a large gene or protein interaction
#' network on the GPU. WebGL (via sigma v3 over a graphology graph) renders the
#' nodes and edges, so tens of thousands of elements stay interactive. When the
#' nodes have no coordinates, a bounded ForceAtlas2 layout places them in the
#' browser; otherwise the given `x` and `y` are used. Categorical node groups
#' take the theme's palette: Paul Tol's bright palette (colour-blind safe) for
#' up to 7 groups, and a 20-colour palette past 7. Hovering over a node
#' fades the rest of the graph and keeps the node, its neighbors and their
#' edges in full colour, and zoom and pan use sigma's camera. When the nodes
#' have groups, a legend of the groups sits where `legend_position` puts it.
#' A numeric `value` column, such as a log2 fold change, colours the nodes on
#' a colour scale with a colour bar in place of that legend, and a `color`
#' column gives each node a colour of its own. The labels of the nodes named
#' in `select_labels`, such as the hubs of a gene network, show at any zoom.
#' Node labels have a halo in the theme background colour, so they stay
#' readable over edges and other nodes. In a Shiny app, clicking a node sets
#' `input$<id>_selected` to the clicked node id, and clicking the empty canvas
#' clears it. With a `link_group`, or through [link_plots()], a gene selected
#' in a linked volcano stands out in the network, and a node clicked in the
#' network is selected in the volcano.
#'
#' @param nodes A data frame of nodes, with an `id` column (coerced to
#'   character). Optional columns are `x` and `y` (precomputed coordinates),
#'   `size` (node radius in px), `group` (categorical, mapped to a palette
#'   color), `label` (display name, `id` by default), `value` (numeric, mapped
#'   to a colour scale, see `colormap`) and `color` (a colour per node, any
#'   CSS or R colour). A factor `group` fixes the order of the legend and the
#'   colours to its levels, and keeps unused levels in the legend, the way
#'   `drop = FALSE` does in ggplot2. Other groups go in the order the nodes
#'   have them. A node takes its colour from `color`, else from `value`, else
#'   from `group`; a node with `NA` in `value` is grey, with an "NA" entry
#'   under the colour bar. An infinite `value` is drawn the same way, with a
#'   warning. With a `value` column the colour bar takes the
#'   place of the legend of the groups, and with a `color` column and no
#'   `value` column there is no legend.
#' @param edges A data frame of edges with columns `source` and `target` holding
#'   node ids, an optional numeric `weight` column, and an optional `color`
#'   column giving a per-edge color (edges without one take
#'   `default_edge_color`). Edge width follows the absolute weight, scaled over
#'   the weights in the graph to 1.7-6 px, and the layout pulls nodes together
#'   by the absolute weight, so a negative weight (as in a correlation network)
#'   counts by its size.
#' @param layout Either `"forceatlas2"` (run a layout when coordinates are
#'   missing) or `"precomputed"` (require and use `x`/`y` from `nodes`).
#' @param iterations Number of ForceAtlas2 iterations (bounded internally).
#' @param default_node_color Fallback node color for nodes without a `group`.
#' @param default_edge_color Colour of an edge with no colour of its own.
#'   `NULL` (the default) takes the theme background with a fifth of the
#'   theme foreground mixed in, so edges stay quieter than the nodes and the
#'   labels on a light and on a dark background.
#' @param label_threshold Minimum node size (px) on screen for its label to
#'   render. At the default of 4, nodes of the default size are labelled at
#'   the starting zoom, and the renderer's label grid keeps the labels from
#'   crowding. Where the letters of two labels would run into each other,
#'   the label of the smaller node is left out.
#' @param default_node_size Node radius (px) used when `size` is absent.
#' @param directed Draw the graph as directed, with arrowheads. When `TRUE`,
#'   `A -> B` and `B -> A` are kept as distinct edges; when `FALSE` (the default)
#'   the graph is undirected and a reciprocal pair collapses to one line.
#' @param palette Optional character vector of hex colors that replaces the
#'   default categorical palette of the node groups.
#' @param show_legend Draw a legend of the node groups, where
#'   `legend_position` puts it, when `nodes` has a `group` column.
#' @param bounded_view Keep pan and zoom inside the graph: zooming out stops at
#'   the view that shows all of it, a pan stops at its edges, and zooming in
#'   stops at 1/10,000 of its range. `FALSE` lets the view move freely. Either
#'   way, a double-click or the reset button in the top right corner of the plot
#'   goes back to the view of the whole graph.
#' @param theme Optional named list of theme overrides (colors, fonts, ...),
#'   merged over the component defaults in the browser. `NULL` uses the default
#'   theme.
#'   Its `padding` entry is the space in px between the edge of the widget and
#'   the plot: one number for every side, or numbers named `top`, `right`,
#'   `bottom` and `left` in a list or vector. A side left out keeps the default
#'   of 10.
#'   Its `categorical` entry is an ordered palette: the colours go to the node
#'   groups in order, and names on the colours are not matched to them.
#'   A colour given as a CSS custom property, such as
#'   `background = "var(--bg)"`, takes the value the page gives it when the plot
#'   draws. When the page later changes the property, the parts drawn on a
#'   canvas keep the old colour until the plot draws again. To update them,
#'   resize the widget or render it again.
#' @param width,height Widget dimensions (any valid CSS size).
#' @param element_id Optional explicit DOM id.
#' @param colormap Colour scale of the `value` column of `nodes`:
#'   `"viridis"` (the default) or `"ltc"`, or the diverging `"rdbu"` and
#'   `"ltcdiv"`, whose neutral middle sits at `vcenter`. Without a `value`
#'   column it changes nothing.
#' @param vmin,vmax Low and high ends of the colour range of `value`. `NULL`
#'   (the default) takes the range of the values, and with a diverging
#'   colormap a range symmetric about `vcenter`. A value past an end takes
#'   the colour of that end.
#' @param vcenter The value a diverging colormap puts at its neutral middle.
#'   The automatic range is symmetric about it, and a `vmin` or `vmax` given
#'   alone is mirrored about it. `NULL` (the default) is 0.
#' @param legend_title Title of the legend: of the colour bar of `value`,
#'   `"value"` when `NULL` (the default), or of the legend of the groups,
#'   none when `NULL`. The tooltip names the value of a node by it too.
#' @param select_labels Optional character vector of node ids whose labels
#'   always show, such as the hubs of a gene network: at any zoom and
#'   whatever `label_threshold`, while the node is on screen. Each label sits
#'   next to its node, or a little away from it with a leader line, clear of
#'   the other labels. Meant for a few dozen nodes.
#' @param size_by Optional name of a numeric column of `nodes` that sets the
#'   size of each node, such as its number of partners, with a key of the
#'   sizes where `legend_position` puts the legend: under the colour bar or
#'   the legend at the right, or beside it above or under the graph. The
#'   area of a node grows linearly with the value: the lowest value gets the
#'   smaller radius of `size_range` and the highest the larger. The key names
#'   round values between them. A missing value takes `default_node_size`,
#'   and an infinite one too, with a warning. Give `size_by` or a `size`
#'   column, not both.
#' @param size_range The radius in px of the node with the lowest and of the
#'   node with the highest `size_by` value, at the view of the whole graph:
#'   two numbers above 0, 3 and 12 by default. Nodes grow as the view zooms
#'   in.
#' @param size_title Title of the size key: a single string. `NULL` (the
#'   default) takes the name of the `size_by` column.
#' @param link_group Name of a link group: a selection or hover in this plot
#'   then shows in the other plots of the group, as [link_plots()] describes.
#'   A click on a node selects it, and a click on the empty canvas clears the
#'   selection. `NULL` (the default) links the plot to none.
#' @param link_key Name of the column of `nodes` whose values match marks
#'   across linked plots, such as gene symbols. `NULL` (the default) takes
#'   the node `id`.
#' @param legend_position Where the legend of the node groups goes:
#'   `"right"`, the default, in a column right of the graph; `"top"`, in a row
#'   above it; `"bottom"`, in a row under it; or `"none"`, which draws no
#'   legend, as `show_legend = FALSE` does. Hovering a legend entry fades the
#'   nodes, edges and labels of the other groups. A click keeps one group
#'   picked out until a second click on it or a click on empty space.
#' @param title,subtitle,caption Optional text around the plot, each a
#'   single string. The title goes at the top left in semibold, and the
#'   subtitle under it in a muted colour, on up to two lines. The caption goes
#'   at the bottom left in a smaller muted font, such as for the source of the
#'   data. The plot takes the height they leave, and the PNG and SVG exports
#'   keep them. `NULL` or `NA`, the default, draws none.
#' @return An `htmlwidget` object.
#' @examples
#' # The STRING 12.5 network (CC BY 4.0) of the airway genes that respond to
#' # dexamethasone: adjusted p < 0.01 and |log2 FC| of 1 or more in DESeq2
#' # (Himes et al. 2014), linked at a combined score of 0.7 or more. Here are
#' # 19 of its 20 genes with the most partners, those linked to another of
#' # the 20, and the 32 links between them. `partners` counts the links of
#' # each gene among all 424 linked genes of the network.
#' genes <- data.frame(
#'   id = c(
#'     "JUN", "GNG2", "PPARG", "COL1A1", "ESR1", "COL4A1", "BRCA1", "ACTA2",
#'     "ITGA2", "PIK3R1", "ACTG2", "ITGA8", "FOXO1", "FOXO3", "ATF3",
#'     "PLCG2", "TUBA4A", "TUBA1A", "ITGA11"
#'   ),
#'   value = c(
#'     -1.21, -1.11, 1.04, -1.31, -1.17, 1.31, -1.21, 1.14, -1.02, 1.54,
#'     1.63, 1.18, 2.23, 1.26, 1.92, 1.63, -1.56, -1.22, -1.72
#'   ),
#'   partners = c(
#'     19, 19, 18, 16, 14, 13, 12, 12, 12, 12, 11, 11, 11, 11, 10, 10, 10,
#'     10, 10
#'   )
#' )
#' links <- data.frame(
#'   source = c(
#'     "ACTA2", "ACTA2", "ACTA2", "ACTA2", "COL1A1", "ITGA8", "COL1A1",
#'     "COL1A1", "TUBA4A", "TUBA4A", "FOXO3", "PPARG", "PPARG", "ITGA2",
#'     "ITGA11", "PIK3R1", "ITGA8", "ITGA11", "ITGA8", "PIK3R1", "FOXO3",
#'     "ESR1", "ATF3", "BRCA1", "ESR1", "ITGA8", "ESR1", "ACTG2", "ESR1",
#'     "BRCA1", "BRCA1", "PIK3R1"
#'   ),
#'   target = c(
#'     "COL1A1", "TUBA4A", "TUBA1A", "ACTG2", "COL4A1", "COL1A1", "ITGA11",
#'     "ITGA2", "ACTG2", "TUBA1A", "PPARG", "FOXO1", "JUN", "COL4A1",
#'     "ITGA2", "ITGA2", "ITGA2", "COL4A1", "ITGA11", "GNG2", "FOXO1",
#'     "FOXO3", "JUN", "JUN", "JUN", "COL4A1", "FOXO1", "TUBA1A", "PIK3R1",
#'     "ESR1", "PIK3R1", "PLCG2"
#'   ),
#'   weight = c(
#'     0.888, 0.894, 0.922, 0.999, 0.74, 0.777, 0.94, 0.992, 0.894, 0.999,
#'     0.702, 0.871, 0.932, 0.898, 0.912, 0.915, 0.918, 0.796, 0.924, 0.847,
#'     0.938, 0.961, 0.999, 0.907, 0.997, 0.754, 0.96, 0.932, 0.987, 0.999,
#'     0.745, 0.99
#'   )
#' )
#' network(genes, links,
#'   colormap = "rdbu", legend_title = "log2 fold change",
#'   size_by = "partners", size_title = "STRING partners",
#'   title = "STRING hubs of the dexamethasone response",
#'   subtitle = "airway, 19 hub genes coloured by log2 fold change, sized by partners"
#' )
#' @export
network <- function(nodes,
                    edges,
                    layout = c("forceatlas2", "precomputed"),
                    iterations = 200,
                    default_node_color = "#7c8598",
                    default_edge_color = NULL,
                    label_threshold = 4,
                    default_node_size = 4,
                    directed = FALSE,
                    palette = NULL,
                    show_legend = TRUE,
                    bounded_view = TRUE,
                    theme = NULL,
                    width = NULL,
                    height = NULL,
                    element_id = NULL,
                    colormap = c("viridis", "rdbu", "ltc", "ltcdiv"),
                    vmin = NULL,
                    vmax = NULL,
                    vcenter = NULL,
                    legend_title = NULL,
                    select_labels = NULL,
                    size_by = NULL,
                    size_range = c(3, 12),
                    size_title = NULL,
                    link_group = NULL,
                    link_key = NULL,
                    legend_position = "right",
                    title = NULL,
                    subtitle = NULL,
                    caption = NULL) {
  if (!is.data.frame(nodes)) {
    stop("`nodes` must be a data frame.", call. = FALSE)
  }
  colormap <- match.arg(colormap)
  vmin <- bv_optional_number(vmin, "vmin")
  vmax <- bv_optional_number(vmax, "vmax")
  vcenter <- bv_optional_number(vcenter, "vcenter")
  if (!is.null(legend_title) &&
    (!is.character(legend_title) || length(legend_title) != 1L ||
      is.na(legend_title))) {
    stop("`legend_title` has to be a single string, or NULL.", call. = FALSE)
  }
  if (!is.data.frame(edges)) {
    stop("`edges` must be a data frame.", call. = FALSE)
  }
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
  if (!"id" %in% names(nodes)) {
    stop("`nodes` must contain an `id` column.", call. = FALSE)
  }
  if (!all(c("source", "target") %in% names(edges))) {
    stop("`edges` must contain `source` and `target` columns.", call. = FALSE)
  }
  layout <- match.arg(layout)
  bv_require_nonempty(nrow(nodes), "nodes")

  # [[ ]] reads a column by its exact name: `$` would take `x_pos` for a
  # missing `x`, or `group_id` for a missing `group`.
  id <- as.character(nodes[["id"]])
  source <- as.character(edges[["source"]])
  target <- as.character(edges[["target"]])

  # Structural integrity: unique node ids and edges that reference real nodes.
  dup <- unique(id[duplicated(id)])
  if (length(dup) > 0L) {
    stop(sprintf("duplicate node id(s): %s", paste(dup, collapse = ", ")),
      call. = FALSE
    )
  }
  dangling <- unique(c(source[!(source %in% id)], target[!(target %in% id)]))
  if (length(dangling) > 0L) {
    stop(sprintf(
      "edge endpoint(s) not found among node ids: %s",
      paste(dangling, collapse = ", ")
    ), call. = FALSE)
  }
  if (layout == "precomputed" && (is.null(nodes[["x"]]) || is.null(nodes[["y"]]))) {
    stop(
      "network layout \"precomputed\" requires `x` and `y` columns in `nodes`.",
      call. = FALSE
    )
  }

  columns <- list(
    id = id,
    source = source,
    target = target
  )
  if (!is.null(nodes[["x"]]) && !is.null(nodes[["y"]])) {
    x <- bv_require_numeric(nodes[["x"]], "x")
    bv_check_finite(x, "x")
    y <- bv_require_numeric(nodes[["y"]], "y")
    bv_check_finite(y, "y")
    columns$x <- x
    columns$y <- y
  }
  size_key <- NULL
  if (!is.null(size_by)) {
    sized <- bv_network_size_by(nodes, size_by, size_range, size_title)
    columns$size <- sized$radii
    size_key <- sized$key
  } else if (!is.null(nodes[["size"]])) {
    size <- bv_require_numeric(nodes[["size"]], "size")
    bv_check_finite(size, "size")
    columns$size <- size
  }
  if (!is.null(edges[["weight"]])) {
    weight <- bv_require_numeric(edges[["weight"]], "weight")
    bv_check_finite(weight, "weight")
    columns$weight <- weight
  }
  if (!is.null(edges[["color"]])) {
    columns$color <- bv_colour(as.character(edges[["color"]]))
  }
  if (!is.null(nodes[["value"]])) {
    # A missing value stays NA: the node is grey, with an "NA" entry under
    # the colour bar, and no warning. An infinite value has no place on the
    # bar and is drawn the same way, with a warning. Python words it the
    # same.
    value <- bv_require_numeric(nodes[["value"]], "value")
    n_inf <- sum(is.infinite(value))
    if (n_inf > 0L) {
      warning(sprintf(
        "`value` has %d infinite value(s); those nodes are drawn as missing.",
        n_inf
      ), call. = FALSE)
    }
    columns$value <- value
  }
  keys <- bv_link_key_column(nodes, link_key)
  if (!is.null(keys)) columns$key <- keys

  meta <- list()
  if (!is.null(nodes[["label"]])) {
    meta$nodeLabels <- as.character(nodes[["label"]])
  }
  if (!is.null(nodes[["color"]])) {
    meta$nodeColor <- bv_colour(as.character(nodes[["color"]]))
  }
  if (!is.null(nodes[["group"]])) {
    meta$nodeGroup <- as.character(nodes[["group"]])
    # A factor is someone stating the order they want. Send the levels along
    # so the browser orders the legend and the colours by them, not by the
    # group the first node happens to have.
    if (is.factor(nodes[["group"]])) {
      meta$nodeGroupLevels <- levels(nodes[["group"]])
    }
  }

  options <- list(
    layout = layout,
    iterations = iterations,
    defaultNodeColor = bv_colour(default_node_color),
    labelThreshold = label_threshold,
    defaultNodeSize = default_node_size,
    directed = directed,
    showLegend = show_legend,
    boundedView = bounded_view,
    legendPosition = legend_position,
    colormap = colormap
  )
  options$vmin <- vmin
  options$vmax <- vmax
  options$vcenter <- vcenter
  options$legendTitle <- legend_title
  select_labels <- bv_network_labels(select_labels, id)
  if (!is.null(select_labels)) options$selectLabels <- select_labels
  if (!is.null(size_key)) options$sizeKey <- size_key
  if (!is.null(keys)) options$linkKey <- "key"
  options$linkGroup <- bv_link_group(link_group)
  if (!is.null(default_edge_color)) {
    # An R colour name CSS lacks, such as "grey85", goes as hex.
    options$defaultEdgeColor <- bv_colour(
      as.character(default_edge_color)[1]
    )
  }
  if (!is.null(palette)) {
    options$palette <- bv_colour(as.character(palette))
  }
  if (!is.null(theme)) options$theme <- theme

  options <- bv_titles(options, title, subtitle, caption)
  plotomics_widget(
    "network", columns,
    meta = meta,
    options = options,
    width = width, height = height, element_id = element_id,
    array_meta = c("nodeLabels", "nodeGroup", "nodeGroupLevels", "nodeColor"),
    array_options = c("palette", "selectLabels")
  )
}

#' Node radii and a size key for the `size_by` column
#'
#' The area of a node grows linearly with its value, from a radius of
#' `size_range[1]` at the lowest value to `size_range[2]` at the highest, as
#' `nodeSizeScale()` in JavaScript and Python's `size_by` find them.
#'
#' @param nodes The nodes data frame.
#' @param size_by,size_range,size_title The arguments of [network()].
#' @return A list of `radii`, one per node (`NA` for a missing value), and
#'   `key`, the list the browser reads as `sizeKey`.
#' @keywords internal
#' @noRd
bv_network_size_by <- function(nodes, size_by, size_range, size_title) {
  if (!is.character(size_by) || length(size_by) != 1L || is.na(size_by) ||
    !(size_by %in% names(nodes))) {
    stop("`size_by` has to name a column of `nodes`.", call. = FALSE)
  }
  if (!is.null(nodes[["size"]])) {
    stop("Give `size_by` or a `size` column of `nodes`, not both.",
      call. = FALSE
    )
  }
  if (!is.numeric(size_range) || length(size_range) != 2L ||
    !all(is.finite(size_range)) || any(size_range <= 0)) {
    stop("`size_range` has to be two numbers above 0.", call. = FALSE)
  }
  if (!is.null(size_title) &&
    (!is.character(size_title) || length(size_title) != 1L ||
      is.na(size_title))) {
    stop("`size_title` has to be a single string, or NULL.", call. = FALSE)
  }
  v <- bv_require_numeric(nodes[[size_by]], size_by)
  n_inf <- sum(is.infinite(v))
  if (n_inf > 0L) {
    warning(sprintf(paste0(
      "`%s` has %d infinite value(s); those nodes take ",
      "`default_node_size`."
    ), size_by, n_inf), call. = FALSE)
  }
  ok <- is.finite(v)
  radii <- rep(NA_real_, length(v))
  title <- if (is.null(size_title)) size_by else size_title
  if (!any(ok)) {
    return(list(radii = radii, key = NULL))
  }
  lo <- min(v[ok])
  hi <- max(v[ok])
  r0 <- size_range[[1]]
  r1 <- size_range[[2]]
  radius <- function(x) {
    if (hi > lo) {
      sqrt(r0^2 + (r1^2 - r0^2) * (x - lo) / (hi - lo))
    } else {
      rep(sqrt((r0^2 + r1^2) / 2), length(x))
    }
  }
  radii[ok] <- radius(v[ok])
  breaks <- bv_size_breaks(lo, hi)
  list(
    radii = radii,
    key = list(
      title = title,
      values = as.list(breaks),
      radii = as.list(radius(breaks))
    )
  )
}

#' Round values for a size key
#'
#' About four values of a step of 1, 2 or 5 times a power of ten, from `lo`
#' to `hi`, as `sizeBreaks()` in JavaScript finds them; `lo` alone when
#' `hi` is not above it.
#'
#' @param lo,hi The lowest and highest value.
#' @param count The number of values to aim for.
#' @return A numeric vector.
#' @keywords internal
#' @noRd
bv_size_breaks <- function(lo, hi, count = 4) {
  if (!(hi > lo)) {
    return(lo)
  }
  raw <- (hi - lo) / count
  power <- 10^floor(log10(raw))
  e <- raw / power
  step <- power * if (e >= sqrt(50)) {
    10
  } else if (e >= sqrt(10)) {
    5
  } else if (e >= sqrt(2)) {
    2
  } else {
    1
  }
  k <- seq(ceiling(lo / step - 1e-9), floor(hi / step + 1e-9))
  signif(k * step, 12)
}

#' Check the nodes `select_labels` names
#'
#' @param select_labels The argument: `NULL`, or a character vector or factor.
#' @param id The node ids, as text.
#' @return `NULL`, or the ids named that `id` has, each once.
#' @keywords internal
#' @noRd
bv_network_labels <- function(select_labels, id) {
  if (is.null(select_labels)) {
    return(NULL)
  }
  if (!(is.character(select_labels) || is.factor(select_labels))) {
    stop("`select_labels` has to be a character vector of node ids.",
      call. = FALSE
    )
  }
  wanted <- unique(as.character(select_labels))
  wanted <- wanted[!is.na(wanted)]
  absent <- setdiff(wanted, id)
  if (length(absent) > 0L) {
    warning(sprintf(
      "`select_labels` names %d node(s) not in the `id` column: %s.",
      length(absent), paste(utils::head(absent, 10L), collapse = ", ")
    ), call. = FALSE)
  }
  intersect(wanted, id)
}

#' Shiny bindings for network
#'
#' Output and render functions that put a [network()] widget in a Shiny app or
#' an interactive R Markdown or Quarto document.
#'
#' In a Shiny app, clicking a node sends its id (a character scalar, not a row
#' index) to `input$<output_id>_selected`. For example, `networkOutput("graph")`
#' fills `input$graph_selected`. The value is `NULL` until the first click.
#'
#' @param output_id Output variable to read from.
#' @param width,height Element size, passed to
#'   [htmlwidgets::shinyWidgetOutput()].
#' @param expr An expression that generates a [network()] widget.
#' @param env The environment in which to evaluate `expr`.
#' @param quoted Whether `expr` is already quoted. Defaults to `FALSE`.
#' @return `networkOutput()` returns a Shiny output UI element;
#'   `renderNetwork()` returns a Shiny render function.
#' @examples
#' if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
#'   ui <- shiny::fluidPage(networkOutput("net"))
#'   server <- function(input, output) {
#'     output$net <- renderNetwork({
#'       network(
#'         nodes = data.frame(id = c("A", "B", "C")),
#'         edges = data.frame(source = c("A", "B"), target = c("B", "C"))
#'       )
#'     })
#'   }
#'   shiny::shinyApp(ui, server)
#' }
#' @name network-shiny
#' @export
networkOutput <- function(output_id, width = "100%", height = "480px") {
  htmlwidgets::shinyWidgetOutput(output_id, "network", width, height,
    package = "plotomics"
  )
}

#' @rdname network-shiny
#' @export
renderNetwork <- function(expr, env = parent.frame(), quoted = FALSE) {
  if (!quoted) {
    expr <- substitute(expr)
  }
  htmlwidgets::shinyRenderWidget(expr, networkOutput, env, quoted = TRUE)
}
