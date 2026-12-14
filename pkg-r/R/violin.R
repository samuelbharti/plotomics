#' Stacked violin plot
#'
#' `violin()` draws one row per feature and one violin per group. A box plot
#' hides bimodality, which in single-cell data is usually the whole story: a
#' gene expressed in half a cluster and silent in the other half can have the
#' same median as one expressed weakly everywhere. The violin shows the shape, and
#' with the rows stacked on a shared x axis, a marker panel reads down the page.
#'
#' The widget draws the densities it is given and estimates none itself. Each
#' violin arrives as a vector of density values on a shared grid, because the
#' choice of kernel bandwidth changes what the figure claims and belongs with
#' the data. [violin_density()] computes the densities from raw values with
#' [stats::density()].
#'
#' @param data A data frame with `feature` and `group` key columns, one row per
#'   violin, in the order to draw them.
#' @param grid Numeric vector: the shared evaluation grid, in ascending order.
#' @param grids Optional numeric matrix, features x `grid`, giving each feature
#'   its own y range. Without it every row shares `grid`, which lets one highly
#'   expressed feature compress the rest into flat lines. Its rows go to the
#'   features in the order the rows are drawn: `features` when given, else the
#'   levels of a factor `feature` column, else the order in which the features
#'   first appear in `data`. `violin_density(per_feature_grid = TRUE)` returns
#'   them in that last order.
#' @param density Numeric matrix, violins x `grid`, of density values.
#' @param median Optional numeric vector, one median per violin, drawn as a tick.
#' @param features,groups Character vectors fixing the row and column order.
#'   Factor `feature` / `group` columns supply them from their levels.
#' @param group_colors One hex colour per group. `NULL` uses the categorical
#'   palette.
#' @param violin_width Fraction of a cell's width the widest violin fills, in
#'   (0, 1]. When rows are short next to the column width (many features, or
#'   a short or wide widget), `violin_aspect` can make it fill less.
#' @param violin_aspect The largest width of the widest violin, as a multiple of
#'   its row height. A violin much wider than its row is tall reads as a flat
#'   band. The cap never makes a violin narrower than four times the label text
#'   size (52 px at the default font size), so the violins stay visible with
#'   many features. It also never makes a violin wider than `violin_width` of
#'   its cell. `NULL` turns the cap off.
#' @param scale_per_violin Scale each violin to its own maximum, in place of the
#'   maximum of its row. Per-row scaling is the default, so groups stay
#'   comparable within a feature.
#' @param show_median,show_feature_labels Toggle the median tick and row labels.
#' @param show_value_axis Draw each row's value axis on the right: round
#'   values along the row's grid, as many as keep a line and a half of text
#'   between their labels, and the one nearest the middle on a row too short
#'   for two.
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
#' @param title,subtitle,caption Optional text around the plot, each a
#'   single string. The title goes at the top left in semibold, and the
#'   subtitle under it in a muted colour, on up to two lines. The caption goes
#'   at the bottom left in a smaller muted font, such as for the source of the
#'   data. The plot takes the height they leave, and the PNG and SVG exports
#'   keep them. `NULL` or `NA`, the default, draws none.
#' @return An `htmlwidget` object.
#' @example man-roxygen/ex-cells.R
#' @examples
#'
#' set.seed(1)
#' cells <- generate_cells(3000)
#' genes <- c("SLC17A7", "GAD1", "AQP4", "PDGFRA", "MBP", "CX3CR1")
#' # One set of values per violin, named "gene|cell type".
#' values <- list()
#' for (gene in genes) {
#'   by_type <- split(cells[[gene]], cells$cell_type)
#'   names(by_type) <- paste(gene, names(by_type), sep = "|")
#'   values <- c(values, by_type)
#' }
#' d <- violin_density(values)
#' # Most cells of the other types have none of a marker, and their peak at
#' # zero is tall. Scaled each to its own widest point, the violins of the
#' # types that express the gene keep their shape.
#' violin(d$data,
#'   grid = d$grid, density = d$density, median = d$median,
#'   scale_per_violin = TRUE,
#'   title = "Marker genes by cell type",
#'   subtitle = "generated data, log-normalised counts of 3,000 cells"
#' )
#' @export
violin <- function(data,
                   grid,
                   density,
                   grids = NULL,
                   median = NULL,
                   features = NULL,
                   groups = NULL,
                   group_colors = NULL,
                   violin_width = 0.85,
                   scale_per_violin = FALSE,
                   show_median = TRUE,
                   show_feature_labels = TRUE,
                   show_value_axis = TRUE,
                   theme = NULL,
                   width = NULL,
                   height = NULL,
                   element_id = NULL,
                   violin_aspect = 0.8,
                   title = NULL,
                   subtitle = NULL,
                   caption = NULL) {
  if (!is.data.frame(data)) {
    stop("`data` must be a data frame.", call. = FALSE)
  }
  missing_cols <- setdiff(c("feature", "group"), names(data))
  if (length(missing_cols) > 0L) {
    stop(sprintf("`data` is missing column(s): %s",
                 paste(missing_cols, collapse = ", ")), call. = FALSE)
  }
  bv_require_nonempty(nrow(data), "data")
  if (!is.numeric(violin_width) || length(violin_width) != 1L ||
      is.na(violin_width) || violin_width <= 0 || violin_width > 1) {
    stop("`violin_width` must be in (0, 1].", call. = FALSE)
  }
  if (!is.null(violin_aspect) &&
      (!is.numeric(violin_aspect) || length(violin_aspect) != 1L ||
       is.na(violin_aspect) || violin_aspect <= 0)) {
    stop("`violin_aspect` must be a single positive number.", call. = FALSE)
  }

  grid <- bv_require_numeric(grid, "grid")
  bv_check_finite(grid, "grid")
  # Each step between two values that are there has to go up, as Python
  # checks it; a missing value is warned about above and drawn.
  if (any(diff(grid) < 0, na.rm = TRUE)) {
    stop("`grid` must be ascending.", call. = FALSE)
  }
  dm <- as.matrix(density)
  if (nrow(dm) != nrow(data)) {
    stop("`density` must have one row per violin.", call. = FALSE)
  }
  if (ncol(dm) != length(grid)) {
    stop("`density` must have one column per `grid` entry.", call. = FALSE)
  }

  columns <- list(
    feature = as.character(data$feature),
    group = as.character(data$group)
  )

  if (is.null(features) && is.factor(data$feature)) features <- levels(data$feature)
  if (is.null(groups) && is.factor(data$group)) groups <- levels(data$group)
  # Colours need an order to match: without `groups`, use the groups in order
  # of first appearance, which is the order the browser uses.
  if (is.null(groups) && !is.null(group_colors)) groups <- unique(columns$group)

  meta <- list(
    grid = I(as.numeric(grid)),
    # Row-major: the component indexes it as violin * gridLen + k.
    density = I(as.numeric(t(dm)))
  )
  if (!is.null(grids)) {
    gm <- as.matrix(grids)
    if (ncol(gm) != length(grid)) {
      stop("`grids` must have one column per `grid` entry.", call. = FALSE)
    }
    n_feat <- if (is.null(features)) length(unique(columns$feature)) else length(features)
    if (nrow(gm) != n_feat) {
      stop("`grids` must have one row per feature.", call. = FALSE)
    }
    meta$grids <- I(as.numeric(t(gm)))
  }
  if (!is.null(features)) {
    features <- as.character(features)
    unknown <- setdiff(unique(columns$feature), features)
    if (length(unknown) > 0L) {
      stop(sprintf("feature(s) not present in `features`: %s",
                   paste(utils::head(unknown, 5), collapse = ", ")), call. = FALSE)
    }
    meta$features <- I(features)
  }
  if (!is.null(groups)) {
    groups <- as.character(groups)
    unknown <- setdiff(unique(columns$group), groups)
    if (length(unknown) > 0L) {
      stop(sprintf("group(s) not present in `groups`: %s",
                   paste(utils::head(unknown, 5), collapse = ", ")), call. = FALSE)
    }
    meta$groups <- I(groups)
    if (!is.null(group_colors)) {
      if (length(group_colors) != length(groups)) {
        stop("`group_colors` must have one entry per group.", call. = FALSE)
      }
      meta$groupColors <- I(bv_colour(as.character(group_colors)))
    }
  }
  if (!is.null(median)) {
    if (length(median) != nrow(data)) {
      stop("`median` must have one entry per violin.", call. = FALSE)
    }
    meta$median <- I(as.numeric(median))
  }

  # Plain numbers: a named vector or a matrix would reach the browser as
  # an object or an array. NULL, and Inf, reach it as null: no cap.
  aspect <- if (is.null(violin_aspect)) NULL else as.numeric(violin_aspect)
  options <- list(
    violinWidth = as.numeric(violin_width),
    violinAspect = aspect,
    scalePerViolin = scale_per_violin,
    showMedian = show_median,
    showFeatureLabels = show_feature_labels,
    showValueAxis = show_value_axis
  )
  if (!is.null(theme)) options$theme <- theme

  options <- bv_titles(options, title, subtitle, caption)
  plotomics_widget(
    "violin", columns,
    meta = meta,
    options = options,
    width = width, height = height, element_id = element_id
  )
}

#' Kernel densities on a shared grid
#'
#' Evaluates the density of every group on one grid that spans all of them, so
#' the violins can be compared. A group with fewer than two distinct values gets
#' a flat zero row and no error, since a cluster with one cell does occur in
#' real data.
#'
#' @param values A named list of numeric vectors, one per violin. Names of the
#'   form `"feature|group"` are split into the two key columns.
#' @param n Grid resolution.
#' @param adjust Bandwidth multiplier, passed to [stats::density()].
#' @param per_feature_grid Give each feature its own grid, from the smallest
#'   to the largest of its own values, and evaluate its violins there. The
#'   violins of one feature stay comparable, and a feature with large values
#'   no longer flattens the rest. Pass the `grids` it returns to [violin()].
#' @return A list with `data` (the key columns), `grid` (`n` points from the
#'   smallest to the largest value), `grids` (with `per_feature_grid = TRUE`,
#'   a matrix with one row of `n` points per feature, in the order the
#'   features first appear; else `NULL`), `density` (violins x `n`, each
#'   violin on the grid of its feature) and `median`.
#' @example man-roxygen/ex-cells.R
#' @examples
#'
#' set.seed(1)
#' cells <- generate_cells(3000)
#' # Two violins of MBP: low in OPC, high in Oligo.
#' str(violin_density(list(
#'   "MBP|OPC" = cells$MBP[cells$cell_type == "OPC"],
#'   "MBP|Oligo" = cells$MBP[cells$cell_type == "Oligo"]
#' )))
#'
#' # A feature with large values keeps its own range: UMI counts run into
#' # the thousands, and log-normalised MBP up to about 5.
#' by_class <- function(v, feature) {
#'   v <- split(v, cells$class)
#'   setNames(v, paste(feature, names(v), sep = "|"))
#' }
#' d <- violin_density(
#'   c(by_class(cells$n_umi, "UMIs"), by_class(cells$MBP, "MBP")),
#'   per_feature_grid = TRUE
#' )
#' violin(d$data,
#'   grid = d$grid, grids = d$grids, density = d$density,
#'   median = d$median, scale_per_violin = TRUE,
#'   title = "UMIs per cell and MBP expression by class",
#'   subtitle = "generated data, 3,000 cells in 3 classes"
#' )
#' @export
violin_density <- function(values, n = 64L, adjust = 1,
                           per_feature_grid = FALSE) {
  if (!length(values) || is.null(names(values))) {
    stop("`values` must be a named list of numeric vectors.", call. = FALSE)
  }
  per_feature_grid <- bv_require_flag(per_feature_grid, "per_feature_grid")
  all_v <- unlist(values, use.names = FALSE)
  all_v <- all_v[is.finite(all_v)]
  if (!length(all_v)) {
    stop("`values` contains no finite numbers.", call. = FALSE)
  }
  from <- min(all_v)
  to <- max(all_v)
  if (from == to) to <- from + 1
  grid <- seq(from, to, length.out = n)

  parts <- strsplit(names(values), "|", fixed = TRUE)
  feature <- vapply(parts, function(p) p[1], character(1))
  group <- vapply(parts, function(p) if (length(p) > 1) p[2] else "", character(1))

  # The ends of each feature's grid, one column per feature in order of first
  # appearance: its own range, or the shared one. A feature with no finite
  # value keeps the shared range, and one with a single value spans 1 from it.
  feats <- unique(feature)
  ends <- vapply(feats, function(f) {
    if (!per_feature_grid) return(c(from, to))
    v <- unlist(values[feature == f], use.names = FALSE)
    v <- v[is.finite(v)]
    if (!length(v)) return(c(from, to))
    lo <- min(v)
    hi <- max(v)
    if (lo == hi) hi <- lo + 1
    c(lo, hi)
  }, numeric(2), USE.NAMES = FALSE)
  grids <- NULL
  if (per_feature_grid) {
    grids <- t(vapply(seq_along(feats), function(k) {
      seq(ends[1L, k], ends[2L, k], length.out = n)
    }, numeric(n)))
    rownames(grids) <- feats
  }
  row_of <- match(feature, feats)

  dens <- t(vapply(seq_along(values), function(i) {
    v <- values[[i]]
    v <- v[is.finite(v)]
    if (length(v) < 2L || length(unique(v)) < 2L) return(rep(0, n))
    k <- row_of[i]
    d <- stats::density(v, from = ends[1L, k], to = ends[2L, k], n = n,
                        adjust = adjust)
    d$y
  }, numeric(n)))
  rownames(dens) <- names(values)
  med <- vapply(values, function(v) {
    v <- v[is.finite(v)]
    if (!length(v)) NA_real_ else stats::median(v)
  }, numeric(1))

  list(
    data = data.frame(feature = feature, group = group,
                      stringsAsFactors = FALSE),
    grid = grid,
    grids = grids,
    density = dens,
    median = unname(med)
  )
}

#' Shiny bindings for violin
#'
#' Output and render functions that put a [violin()] widget in a Shiny app or an
#' interactive R Markdown or Quarto document.
#'
#' @param output_id Output variable to read from.
#' @param width,height Element size, passed to
#'   [htmlwidgets::shinyWidgetOutput()].
#' @param expr An expression that generates a [violin()] widget.
#' @param env The environment in which to evaluate `expr`.
#' @param quoted Whether `expr` is already quoted. Defaults to `FALSE`.
#' @return `violinOutput()` returns a Shiny output UI element; `renderViolin()`
#'   returns a Shiny render function.
#' @examples
#' if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
#'   ui <- shiny::fluidPage(violinOutput("vln"))
#'   server <- function(input, output) {
#'     output$vln <- renderViolin({
#'       d <- violin_density(list(`G1|A` = rnorm(100), `G1|B` = rnorm(100, 2)))
#'       violin(d$data, grid = d$grid, density = d$density, median = d$median)
#'     })
#'   }
#'   shiny::shinyApp(ui, server)
#' }
#' @name violin-shiny
#' @export
violinOutput <- function(output_id, width = "100%", height = "560px") {
  htmlwidgets::shinyWidgetOutput(output_id, "violin", width, height,
    package = "plotomics"
  )
}

#' @rdname violin-shiny
#' @export
renderViolin <- function(expr, env = parent.frame(), quoted = FALSE) {
  if (!quoted) {
    expr <- substitute(expr)
  }
  htmlwidgets::shinyRenderWidget(expr, violinOutput, env, quoted = TRUE)
}
