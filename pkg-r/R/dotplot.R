#' Marker gene dot plot
#'
#' `dotplot()` draws features down the rows and groups across the columns. Each
#' cell is a dot: its size is the fraction of the group that expresses the gene,
#' and its colour is the expression level. The dot uses two channels because
#' colour alone cannot separate "high in a few cells" from "moderate in all of
#' them", and that difference usually decides whether a gene is a marker.
#'
#' Dot area, not radius, is proportional to the percentage. A radius scaled
#' linearly would quadruple the ink for a doubled percentage, and that is the
#' classic way a dot plot overstates its strongest cells.
#'
#' Rows and columns are drawn in the order given. Sorting genes by the group
#' they best mark is an analysis decision, so the component does not do it.
#'
#' @param data A data frame in long form, one row per dot, with `gene` and
#'   `cluster` key columns, a `pct` column (percent expressing, 0-100) that sets
#'   the dot size, and a `value` column (expression level) that sets the dot
#'   colour. A missing `value`, such as the NaN of a scaled gene that is
#'   constant across groups, is drawn as an open ring and left out of the colour
#'   scale. A missing `pct` draws no dot. Both give a warning.
#' @param genes Character vector fixing the row order, naming each gene once.
#'   A factor `gene` column supplies it from its levels. Defaults to the order
#'   of appearance.
#' @param clusters Character vector fixing the column order, in the same way as
#'   `genes` fixes the row order.
#' @param value_label,size_label Legend titles.
#' @param colormap Colour ramp for the colour channel: `"viridis"`,
#'   `"rdbu"`, `"ltc"` (an earthy teal to sand to rust sequential ramp) or
#'   `"ltcdiv"` (its diverging counterpart, neutral cream at the midpoint). A
#'   diverging ramp puts its middle colour on 0, so scaled expression reads
#'   above and below the mean.
#' @param max_radius Radius in pixels of the largest dot, the dot of a
#'   percentage of `size_max` or more. A single positive number.
#' @param size_max The percentage that gets the largest dot, a single number
#'   above 0 and at most 100. Lower it when every group has few cells
#'   expressing, so the dots stay large enough to read. A higher percentage
#'   draws the largest dot too.
#' @param value_domain Length-2 numeric fixing the colour scale. `NULL` uses the
#'   data range, or for a diverging ramp a range centred on 0. Set it when
#'   comparing two dot plots side by side.
#' @param show_grid,show_legend Toggle the gridlines and the legends.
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
#' @param legend_position Where the colour bar and the size legend go:
#'   `"right"`, the default, one under the other right of the grid; `"top"`
#'   or `"bottom"`, side by side in a band above the grid or under its column
#'   labels; or `"none"`, as `show_legend = FALSE`.
#' @param title,subtitle,caption Optional text around the plot, each a
#'   single string. The title goes at the top left in semibold, and the
#'   subtitle under it in a muted colour, on up to two lines. The caption goes
#'   at the bottom left in a smaller muted font, such as for the source of the
#'   data. The plot takes the height they leave, and the PNG and SVG exports
#'   keep them. `NULL` or `NA`, the default, draws none.
#' @return An `htmlwidget` object.
#' @examples
#' df <- expand.grid(gene = c("CD3D", "MS4A1"), cluster = c("T", "B"),
#'                   stringsAsFactors = FALSE)
#' df$pct <- c(88, 4, 6, 91)
#' df$value <- c(2.4, 0.1, 0.2, 2.7)
#' dotplot(df)
#' @export
dotplot <- function(data,
                    genes = NULL,
                    clusters = NULL,
                    value_label = "mean expression",
                    size_label = "% expressing",
                    colormap = c("viridis", "rdbu", "ltc", "ltcdiv"),
                    max_radius = 9,
                    size_max = 100,
                    value_domain = NULL,
                    show_grid = TRUE,
                    show_legend = TRUE,
                    theme = NULL,
                    width = NULL,
                    height = NULL,
                    element_id = NULL,
                    legend_position = "right",
                    title = NULL,
                    subtitle = NULL,
                    caption = NULL) {
  if (!is.data.frame(data)) {
    stop("`data` must be a data frame.", call. = FALSE)
  }
  missing_cols <- setdiff(c("gene", "cluster", "pct", "value"), names(data))
  if (length(missing_cols) > 0L) {
    stop(sprintf("`data` is missing column(s): %s",
                 paste(missing_cols, collapse = ", ")), call. = FALSE)
  }
  colormap <- match.arg(colormap)
  bv_require_nonempty(nrow(data), "data")

  pct <- bv_require_numeric(data$pct, "pct")
  bv_check_finite(pct, "pct")
  if (any(pct < 0 | pct > 100, na.rm = TRUE)) {
    stop("`pct` must be a percentage in [0, 100].", call. = FALSE)
  }
  value <- bv_require_numeric(data$value, "value")
  bv_check_finite(value, "value")
  if (!is.numeric(max_radius) || length(max_radius) != 1L ||
    !is.finite(max_radius) || max_radius <= 0) {
    stop("`max_radius` has to be a single positive number.", call. = FALSE)
  }
  if (!is.numeric(size_max) || length(size_max) != 1L ||
    !is.finite(size_max) || size_max <= 0 || size_max > 100) {
    stop("`size_max` has to be a single number above 0 and at most 100.",
      call. = FALSE
    )
  }
  top <- suppressWarnings(max(pct, na.rm = TRUE))
  if (is.finite(top) && top > 0 && top <= 1 && size_max > 1) {
    warning(paste0(
      "Every `pct` is 1 or less. `pct` is a percentage from 0 to 100, so ",
      "fractions from 0 to 1 draw every dot tiny. Multiply fractions by 100, ",
      "or lower `size_max` when every group has few cells expressing."
    ), call. = FALSE)
  }

  columns <- list(
    gene = as.character(data$gene),
    cluster = as.character(data$cluster),
    pct = pct,
    value = value
  )

  # A factor is the caller stating the order they want, which for a dot plot is
  # the whole point: the diagonal only appears under a deliberate ordering.
  if (is.null(genes) && is.factor(data$gene)) genes <- levels(data$gene)
  if (is.null(clusters) && is.factor(data$cluster)) clusters <- levels(data$cluster)

  meta <- list(valueLabel = value_label, sizeLabel = size_label)
  # A name given twice leaves one row or column empty, and its dots all go
  # to the other.
  check_once <- function(order, arg, what) {
    twice <- unique(order[order %in% order[duplicated(order)]])
    if (length(twice) > 0L) {
      stop(sprintf(
        "`%s` has to name each %s once; repeated: %s.", arg, what,
        paste(utils::head(twice, 5), collapse = ", ")
      ), call. = FALSE)
    }
  }
  if (!is.null(genes)) {
    genes <- as.character(genes)
    check_once(genes, "genes", "gene")
    unknown <- setdiff(unique(columns$gene), genes)
    if (length(unknown) > 0L) {
      stop(sprintf("gene(s) not present in `genes`: %s",
                   paste(utils::head(unknown, 5), collapse = ", ")), call. = FALSE)
    }
    meta$genes <- I(genes)
  }
  if (!is.null(clusters)) {
    clusters <- as.character(clusters)
    check_once(clusters, "clusters", "cluster")
    unknown <- setdiff(unique(columns$cluster), clusters)
    if (length(unknown) > 0L) {
      stop(sprintf("cluster(s) not present in `clusters`: %s",
                   paste(utils::head(unknown, 5), collapse = ", ")), call. = FALSE)
    }
    meta$clusters <- I(clusters)
  }

  options <- list(
    colormap = colormap,
    maxRadius = as.numeric(max_radius),
    sizeMax = as.numeric(size_max),
    showGrid = show_grid,
    showLegend = show_legend
  )
  if (!is.null(value_domain)) {
    if (length(value_domain) != 2L) {
      stop("`value_domain` must be length 2.", call. = FALSE)
    }
    if (!all(is.finite(value_domain))) {
      stop(paste0(
        "`value_domain` must be two finite numbers; for a column with ",
        "missing values, use range(x, na.rm = TRUE)."
      ), call. = FALSE)
    }
    options$valueDomain <- I(as.numeric(value_domain))
  }
  if (!is.null(theme)) options$theme <- theme
  options$legendPosition <- bv_legend_position(legend_position)

  options <- bv_titles(options, title, subtitle, caption)
  plotomics_widget(
    "dotplot", columns,
    meta = meta,
    options = options,
    width = width, height = height, element_id = element_id
  )
}

#' Shiny bindings for dotplot
#'
#' Output and render functions that put a [dotplot()] widget in a Shiny app or
#' an interactive R Markdown or Quarto document.
#'
#' @param output_id Output variable to read from.
#' @param width,height Element size, passed to
#'   [htmlwidgets::shinyWidgetOutput()].
#' @param expr An expression that generates a [dotplot()] widget.
#' @param env The environment in which to evaluate `expr`.
#' @param quoted Whether `expr` is already quoted. Defaults to `FALSE`.
#' @return `dotplotOutput()` returns a Shiny output UI element;
#'   `renderDotplot()` returns a Shiny render function.
#' @examples
#' if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
#'   df <- expand.grid(gene = c("CD3D", "MS4A1"), cluster = c("T", "B"),
#'                     stringsAsFactors = FALSE)
#'   df$pct <- c(88, 4, 6, 91)
#'   df$value <- c(2.4, 0.1, 0.2, 2.7)
#'   ui <- shiny::fluidPage(dotplotOutput("dp"))
#'   server <- function(input, output) {
#'     output$dp <- renderDotplot(dotplot(df))
#'   }
#'   shiny::shinyApp(ui, server)
#' }
#' @name dotplot-shiny
#' @export
dotplotOutput <- function(output_id, width = "100%", height = "560px") {
  htmlwidgets::shinyWidgetOutput(output_id, "dotplot", width, height,
    package = "plotomics"
  )
}

#' @rdname dotplot-shiny
#' @export
renderDotplot <- function(expr, env = parent.frame(), quoted = FALSE) {
  if (!quoted) {
    expr <- substitute(expr)
  }
  htmlwidgets::shinyRenderWidget(expr, dotplotOutput, env, quoted = TRUE)
}
