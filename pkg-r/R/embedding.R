#' Embedding scatter (UMAP / t-SNE / PCA)
#'
#' `embedding()` draws a 2-D scatter of dimensionality-reduction output on the
#' GPU. WebGL (via regl-scatterplot) renders the points, so hundreds of
#' thousands to millions of cells stay interactive. The legend and an
#' optional axis frame are drawn as vector overlays. Lasso selection is on: a
#' drag with Shift held draws a lasso, and so does a drag from the circle that
#' a click on empty space shows. With `mouse_mode = "lasso"` every drag draws
#' one. A click on a point selects it. Selected points keep their colours and
#' the others fade.
#'
#' @param data A data frame with numeric columns `x` and `y` (the embedding
#'   coordinates). An optional `color` column sets the colours: a character or
#'   factor column is categorical (discrete legend), and a numeric column is
#'   continuous (sequential colormap and colorbar). A factor `color` fixes the
#'   legend order and the color assignment to its levels, and keeps unused
#'   levels in the legend, the way `drop = FALSE` does in ggplot2. Character
#'   categories are sorted in natural order ("cluster 2" before "cluster 10"). A
#'   missing `color` is drawn grey and keyed "NA", and a row with a missing `x`
#'   or `y` is not drawn. An optional `label` column supplies per-point tooltip
#'   text.
#' @param point_size Point diameter in pixels. `NULL`, the default, sizes the
#'   points by how many there are: 6 px for up to 5,000 points, 3 px for
#'   500,000 and more, and in between `6 - 1.5 * log10(n / 5000)`, so a small
#'   embedding shows the shape of its clusters and a large one stays fine.
#'   Under the default `point_scale_mode`, the renderer scales the size with
#'   the camera and clamps it to one pixel on a widely scaled plot. Set
#'   `point_scale_mode = "constant"` to draw points at exactly this size.
#' @param point_scale_mode How `point_size` responds to zoom. `"asinh"` and
#'   `"linear"` shrink points as you zoom out, which keeps a dense embedding
#'   readable, but both floor at one pixel once the camera scale drops below
#'   `1 / point_size`. `"constant"` sizes points in literal pixels.
#' @param opacity Point opacity in `[0, 1]`.
#' @param color_mode How to read the `color` column. `"auto"` decides from its
#'   type, and `"categorical"` or `"continuous"` forces one of the two.
#'   `"continuous"` needs a numeric `color`.
#' @param colormap Color ramp for continuous coloring: `"viridis"`, `"rdbu"`,
#'   `"ltc"` (an earthy teal to sand to rust sequential ramp) or `"ltcdiv"`
#'   (its diverging counterpart, neutral cream at the midpoint).
#' @param vmin,vmax Low and high ends of the continuous colour range. `NULL`
#'   (the default) takes the range of the values, and with a diverging
#'   colormap (`"rdbu"`, `"ltcdiv"`) a range symmetric about `vcenter`. A value
#'   past an end takes the colour of that end.
#' @param vcenter The value a diverging colormap puts at its neutral middle.
#'   The automatic range is symmetric about it, and a `vmin` or `vmax` given
#'   alone is mirrored about it. `NULL` (the default) is 0. It changes nothing
#'   with a sequential colormap, or when both `vmin` and `vmax` are given.
#' @param high_on_top With continuous colour, draw the points with higher
#'   values over those with lower ones, so a few high cells stay in view in a
#'   dense cloud. `FALSE` draws them in row order.
#' @param mouse_mode What a plain drag does: `"panZoom"` (the default) pans and
#'   zooms, and `"lasso"` draws a selection.
#' @param x_label,y_label Axis titles (shown when `show_axes = TRUE`).
#' @param aspect How the fitted view maps data units onto pixels. `"fill"`
#'   stretches each axis to fill the canvas, which suits a UMAP, since its axes
#'   carry no units. `"equal"` gives both axes the same units per pixel. Use it
#'   when the axes share units and their relative spread is part of the claim,
#'   as in PCA scores.
#' @param padding Fraction of the data range to add as padding around the fitted
#'   view. A larger value zooms out and leaves more empty space at the edges, so
#'   the canvas border does not clip the outermost points.
#' @param show_axes Draw the axis frame and ticks. Embeddings usually hide their
#'   axes.
#' @param show_legend Draw the legend (discrete swatches or a colorbar).
#' @param bounded_view Keep pan and zoom inside the data: zooming out stops at
#'   the view that shows all of it, a pan stops at its edges, and zooming in
#'   stops at 1/10,000 of its range. `FALSE` lets the view move freely. Either
#'   way, a double-click or the reset button in the top right corner of the plot
#'   goes back to the view of all the data. A double-click also clears the lasso
#'   selection.
#' @param theme Optional named list of theme overrides (colors, fonts, ...),
#'   merged over the component defaults in the browser. `NULL` uses the default
#'   theme.
#'   Its `padding` entry is the space in px between the edge of the widget and
#'   the plot: one number for every side, or numbers named `top`, `right`,
#'   `bottom` and `left` in a list or vector. A side left out keeps the default
#'   of 10.
#'   Its `categorical` entry is an ordered palette: the colours go to the
#'   categories in order, and names on the colours are not matched to them.
#'   It can also name a built-in palette, as for [km()]. The default gives up
#'   to six categories the six hues of Paul Tol's bright scheme, and more
#'   categories the 20-, 28- or 100-colour palette; a missing value is grey.
#'   A colour given as a CSS custom property, such as
#'   `background = "var(--bg)"`, takes the value the page gives it when the plot
#'   draws. When the page later changes the property, the parts drawn on a
#'   canvas keep the old colour until the plot draws again. To update them,
#'   resize the widget or render it again.
#' @param width,height Widget dimensions (any valid CSS size).
#' @param element_id Optional explicit DOM id.
#' @param link_group Name of a link group: a selection or hover in this plot
#'   then shows in the other plots of the group, as [link_plots()] describes.
#'   `NULL` (the default) links the plot to none.
#' @param link_key Name of the column of `data` whose values match marks
#'   across linked plots, such as cell barcodes. `NULL` (the default) takes
#'   the `label` column, or the row number when `data` has none.
#' @param legend_position Where the legend of the categories goes: `"right"`,
#'   the default, in a column right of the points; `"top"` or `"bottom"`, in
#'   rows above or under them; `"none"`; or `"data"`, each category's name
#'   on the plot at the centre of its points (the median of their `x` and `y`),
#'   with a halo in the background colour. A category with under 0.2 percent
#'   of the points gets no name, and a name that would overlap the name of a
#'   category with more points moves aside, or is left out when there is no
#'   room. The colour bar of a numeric `color` stays at the right for every
#'   position but `"none"`. Hovering a legend entry or a point fades the
#'   other categories, and a click on an entry keeps that until a second
#'   click on it, a click on empty space or new data.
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
#' df <- data.frame(
#'   x = cells$x,
#'   y = cells$y,
#'   color = cells$cell_type,
#'   label = cells$barcode
#' )
#' embedding(df,
#'   title = "Cell types of a cortex sample",
#'   subtitle = "generated data, 3,000 cells in 12 types"
#' )
#'
#' # A numeric colour draws a colour ramp: here MBP, a gene of the
#' # oligodendrocytes, which rises along the path from OPC to Oligo.
#' df$color <- cells$MBP
#' embedding(df,
#'   title = "MBP expression",
#'   subtitle = "generated data, log-normalised counts of 3,000 cells"
#' )
#' @export
embedding <- function(data,
                      point_size = NULL,
                      point_scale_mode = c("asinh", "linear", "constant"),
                      opacity = 0.8,
                      color_mode = c("auto", "categorical", "continuous"),
                      colormap = c("viridis", "rdbu", "ltc", "ltcdiv"),
                      vmin = NULL,
                      vmax = NULL,
                      vcenter = NULL,
                      high_on_top = TRUE,
                      mouse_mode = c("panZoom", "lasso"),
                      aspect = c("fill", "equal"),
                      padding = 0.04,
                      x_label = "UMAP 1",
                      y_label = "UMAP 2",
                      show_axes = FALSE,
                      show_legend = TRUE,
                      bounded_view = TRUE,
                      theme = NULL,
                      width = NULL,
                      height = NULL,
                      element_id = NULL,
                      link_group = NULL,
                      link_key = NULL,
                      legend_position = "right",
                      title = NULL,
                      subtitle = NULL,
                      caption = NULL) {
  if (!is.data.frame(data)) {
    stop("`data` must be a data frame.", call. = FALSE)
  }
  if (!all(c("x", "y") %in% names(data))) {
    stop("`data` must contain columns `x` and `y`.", call. = FALSE)
  }
  legend_positions <- c("right", "top", "bottom", "data", "none")
  if (!is.character(legend_position) || length(legend_position) != 1L ||
    !(legend_position %in% legend_positions)) {
    stop(
      "`legend_position` has to be one of \"right\", \"top\", \"bottom\", ",
      "\"data\" or \"none\".",
      call. = FALSE
    )
  }
  color_mode <- match.arg(color_mode)
  colormap <- match.arg(colormap)
  mouse_mode <- match.arg(mouse_mode)
  aspect <- match.arg(aspect)
  point_scale_mode <- match.arg(point_scale_mode)
  if (!is.null(point_size) && (!is.numeric(point_size) ||
    is.factor(point_size) || length(point_size) != 1L ||
    !is.finite(point_size) || point_size <= 0)) {
    stop(
      "`point_size` has to be a single positive number, or NULL to size ",
      "the points by their number.",
      call. = FALSE
    )
  }
  bv_require_nonempty(nrow(data), "data")
  bounded_view <- bv_require_flag(bounded_view, "bounded_view")
  high_on_top <- bv_require_flag(high_on_top, "high_on_top")
  vmin <- bv_optional_number(vmin, "vmin")
  vmax <- bv_optional_number(vmax, "vmax")
  vcenter <- bv_optional_number(vcenter, "vcenter")

  # [[ ]] reads a column by its exact name: `$` would take `x_umap` for a
  # missing `x`.
  x <- bv_require_numeric(data[["x"]], "x")
  bv_check_finite(x, "x")
  y <- bv_require_numeric(data[["y"]], "y")
  bv_check_finite(y, "y")

  columns <- list(x = x, y = y)
  categories <- NULL
  if ("color" %in% names(data)) {
    color <- data[["color"]]
    # Preserve type: numeric -> continuous, character/factor -> categorical.
    if (is.numeric(color)) {
      col <- bv_require_numeric(color, "color")
      if (color_mode != "categorical") bv_check_finite(col, "color")
      columns$color <- col
    } else {
      # Text has no place on a colour ramp.
      if (color_mode == "continuous") {
        stop(
          "`color` has to be numeric for `color_mode = \"continuous\"`; ",
          "it holds text.",
          call. = FALSE
        )
      }
      # A factor is someone stating the order they want. Send the levels along
      # so the browser assigns colors by level, not by whichever
      # category the first row happens to hold.
      if (is.factor(color)) categories <- levels(color)
      columns$color <- as.character(color)
    }
  }
  if ("label" %in% names(data)) {
    columns$label <- as.character(data[["label"]])
  }

  options <- list(
    pointScaleMode = point_scale_mode,
    opacity = opacity,
    colorMode = color_mode,
    colormap = colormap,
    mouseMode = mouse_mode,
    aspect = aspect,
    padding = padding,
    xLabel = x_label,
    yLabel = y_label,
    showAxes = show_axes,
    showLegend = show_legend,
    highOnTop = high_on_top,
    boundedView = bounded_view,
    legendPosition = legend_position
  )
  # Left out when NULL, so the browser takes them from the data.
  if (!is.null(point_size)) options$pointSize <- as.numeric(point_size)
  options$vmin <- vmin
  options$vmax <- vmax
  options$vcenter <- vcenter
  if (!is.null(categories)) options$categories <- as.list(categories)
  if (!is.null(theme)) options$theme <- theme
  keys <- bv_link_key_column(data, link_key)
  if (!is.null(keys)) {
    columns$key <- keys
    options$linkKey <- "key"
  }
  options$linkGroup <- bv_link_group(link_group)

  options <- bv_titles(options, title, subtitle, caption)
  plotomics_widget(
    "embedding", columns,
    options = options,
    width = width, height = height, element_id = element_id
  )
}

#' Check an optional number such as a colour limit
#'
#' @param x The value given: `NULL`, or one finite number.
#' @param name Argument name used in the error message.
#' @return `NULL`, or `x` as a plain double.
#' @keywords internal
#' @noRd
bv_optional_number <- function(x, name) {
  if (is.null(x)) {
    return(NULL)
  }
  if (!is.numeric(x) || is.factor(x) || length(x) != 1L || !is.finite(x)) {
    stop(sprintf("`%s` has to be a single finite number, or NULL.", name),
      call. = FALSE
    )
  }
  as.numeric(x)
}

#' Shiny bindings for embedding
#'
#' Output and render functions that put an [embedding()] widget in a Shiny app
#' or an interactive R Markdown or Quarto document.
#'
#' In a Shiny app, the lasso selection goes back to the server as
#' `input$<output_id>_selected`: a 0-based integer vector of the selected rows.
#' For example, `embeddingOutput("umap")` fills `input$umap_selected`. The value
#' updates after every completed selection and is `NULL` until the first one.
#' A selection the plot takes from its link group (see [link_plots()]) goes
#' there too.
#' A selection the plot takes from its link group (see [link_plots()]) goes
#' there too.
#'
#' @param output_id Output variable to read from.
#' @param width,height Element size, passed to
#'   [htmlwidgets::shinyWidgetOutput()].
#' @param expr An expression that generates an [embedding()] widget.
#' @param env The environment in which to evaluate `expr`.
#' @param quoted Whether `expr` is already quoted. Defaults to `FALSE`.
#' @return `embeddingOutput()` returns a Shiny output UI element;
#'   `renderEmbedding()` returns a Shiny render function.
#' @examples
#' if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
#'   ui <- shiny::fluidPage(embeddingOutput("emb"))
#'   server <- function(input, output) {
#'     output$emb <- renderEmbedding({
#'       embedding(data.frame(x = rnorm(200), y = rnorm(200)))
#'     })
#'   }
#'   shiny::shinyApp(ui, server)
#' }
#' @name embedding-shiny
#' @export
embeddingOutput <- function(output_id, width = "100%", height = "480px") {
  htmlwidgets::shinyWidgetOutput(output_id, "embedding", width, height,
    package = "plotomics"
  )
}

#' @rdname embedding-shiny
#' @export
renderEmbedding <- function(expr, env = parent.frame(), quoted = FALSE) {
  if (!quoted) {
    expr <- substitute(expr)
  }
  htmlwidgets::shinyRenderWidget(expr, embeddingOutput, env, quoted = TRUE)
}
