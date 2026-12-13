#' Spatial map over a tissue image
#'
#' `spatial()` plots measurements at their real coordinates on a slide, on top
#' of the histology image they came from. This is the layout of a spatial
#' transcriptomics experiment. For a spatial assay the tissue is the axis, and a
#' cluster that traces the edge of an invasive front shows something an
#' embedding cannot.
#'
#' The image and the spots share one "contain" fit, computed once, so the spots
#' stay in place over the histology on resize, in full screen and on a high-DPI
#' display.
#'
#' `color` can be a character vector (categorical, discrete legend) or numeric
#' (continuous, sequential ramp with a colourbar), so one view can switch
#' between colouring by cluster and by a gene's expression. The legend sits in a
#' gutter to the right of the image, so it never covers the tissue.
#'
#' @section Scale:
#' Spots are drawn one at a time on a 2-D canvas, which suits a Visium-scale
#' slide of a few thousand spots. The widget does not suit Xenium or CosMx-scale
#' single-cell output: a million cells will not stay interactive here. For that
#' many points, use [embedding()], which draws on the GPU via regl-scatterplot
#' but has no image underlay. This package does not plot a histology image
#' together with a million single cells.
#'
#' @param data A data frame with numeric `x` and `y` columns that give the spot
#'   centres in image pixel coordinates. Optional `color` (character or numeric)
#'   and `label` (tooltip text) columns.
#' @param image URL or path of the tissue image, as the browser will fetch it.
#' @param img_width,img_height Natural size of that image in pixels.
#' @param spot_diameter Spot diameter in image pixels. `NULL` (the default)
#'   takes the median distance from a spot to its nearest neighbour, so
#'   neighbouring spots touch.
#' @param levels,colors Character vectors fixing the categorical order and
#'   colours. `NULL` takes the levels of a factor `color`, else the distinct
#'   values (text in natural order, "2" before "10"; numbers by value), and the
#'   theme palette. When `levels` is given, `colors` needs one entry per level,
#'   and without `levels` at least one per level. A missing `color` is drawn
#'   grey and keyed "NA", and a spot with a missing `x` or `y` is not drawn.
#' @param color_mode `"auto"` (detect from the column type), `"categorical"` or
#'   `"continuous"`.
#' @param colormap Colour ramp for continuous colouring: `"viridis"`,
#'   `"rdbu"`, `"ltc"` (an earthy teal to sand to rust sequential ramp) or
#'   `"ltcdiv"` (its diverging counterpart, neutral cream at the midpoint).
#' @param spot_scale Multiplier on the spot diameter. 1 draws the true size.
#' @param spot_opacity,image_opacity Opacities in `[0, 1]`. Lower the spot
#'   opacity to read the histology underneath.
#' @param show_image,show_legend Toggle the underlay and the legend.
#' @param theme Optional named list of theme overrides.
#'   Its `padding` entry is the space in px between the edge of the widget and
#'   the plot: one number for every side, or numbers named `top`, `right`,
#'   `bottom` and `left` in a list or vector. A side left out keeps the default
#'   of 10.
#'   Its `categorical` entry is an ordered palette: the colours go to the
#'   categories in order, and names on the colours are not matched to them.
#'   A colour given as a CSS custom property, such as
#'   `background = "var(--bg)"`, takes the value the page gives it when the plot
#'   draws. When the page later changes the property, the parts drawn on a
#'   canvas keep the old colour until the plot draws again. To update them,
#'   resize the widget or render it again.
#' @param width,height Widget dimensions (any valid CSS size).
#' @param element_id Optional explicit DOM id.
#' @return An `htmlwidget` object.
#' @examples
#' # The image here is a drawn stand-in, built as a data URI so the example
#' # needs no file. A real slide passes the path or URL of its image.
#' svg <- paste0(
#'   "<svg xmlns='http://www.w3.org/2000/svg' width='300' height='300'>",
#'   "<rect width='300' height='300' fill='#F4ECF0'/>",
#'   "<ellipse cx='150' cy='130' rx='115' ry='95' fill='#D9A9C4'/>",
#'   "</svg>"
#' )
#' tissue <- paste0("data:image/svg+xml,", utils::URLencode(svg, reserved = TRUE))
#' df <- data.frame(
#'   x = c(100, 150, 200), y = c(120, 160, 90),
#'   color = c("Cluster 1", "Cluster 2", "Cluster 1")
#' )
#' spatial(df, image = tissue, img_width = 300, img_height = 300,
#'         spot_diameter = 8)
#' @export
spatial <- function(data,
                    image,
                    img_width,
                    img_height,
                    spot_diameter = NULL,
                    levels = NULL,
                    colors = NULL,
                    color_mode = c("auto", "categorical", "continuous"),
                    colormap = c("viridis", "rdbu", "ltc", "ltcdiv"),
                    spot_scale = 1,
                    spot_opacity = 0.85,
                    image_opacity = 1,
                    show_image = TRUE,
                    show_legend = TRUE,
                    theme = NULL,
                    width = NULL,
                    height = NULL,
                    element_id = NULL) {
  if (!is.data.frame(data)) {
    stop("`data` must be a data frame.", call. = FALSE)
  }
  if (!all(c("x", "y") %in% names(data))) {
    stop("`data` must contain columns `x` and `y`.", call. = FALSE)
  }
  bv_require_nonempty(nrow(data), "data")
  color_mode <- match.arg(color_mode)
  colormap <- match.arg(colormap)
  if (missing(image) || !nzchar(as.character(image)[1])) {
    stop("`image` must be a URL or path the browser can fetch.", call. = FALSE)
  }
  if (!is.numeric(img_width) || !is.numeric(img_height) ||
        img_width <= 0 || img_height <= 0) {
    stop("`img_width` and `img_height` must be positive.", call. = FALSE)
  }
  if (!is.null(spot_diameter) &&
        (!is.numeric(spot_diameter) || length(spot_diameter) != 1L ||
           !is.finite(spot_diameter) || spot_diameter <= 0)) {
    stop(
      "`spot_diameter` must be a positive number, or NULL to take it from ",
      "the spot spacing.",
      call. = FALSE
    )
  }

  x <- bv_require_numeric(data$x, "x")
  y <- bv_require_numeric(data$y, "y")
  bv_check_finite(x, "x")
  bv_check_finite(y, "y")

  columns <- list(x = x, y = y)
  levels_given <- !is.null(levels)
  if (!is.null(data$color)) {
    columns$color <- if (is.numeric(data$color)) {
      as.numeric(data$color)
    } else {
      as.character(data$color)
    }
    # Numbers drawn on a colour ramp warn about a missing or infinite value,
    # as in Python; numbers read as categories key it "NA".
    if (is.numeric(data$color) && color_mode != "categorical") {
      bv_check_finite(columns$color, "color")
    }
    # Levels not given: a factor states them (as in embedding()), else the
    # browser takes the distinct values. `colors` then needs at least one
    # entry per level; extra entries are not used.
    if (!levels_given && is.factor(data$color)) {
      levels <- levels(data$color)
    }
    if (!levels_given && !is.null(colors) && !is.numeric(data$color)) {
      n_levels <- if (is.factor(data$color)) {
        length(levels)
      } else {
        length(unique(stats::na.omit(columns$color)))
      }
      if (length(colors) < n_levels) {
        stop(sprintf(
          "`colors` must have one entry per level: %d levels, %d colours.",
          n_levels, length(colors)
        ), call. = FALSE)
      }
    }
  }
  if (!is.null(data$label)) columns$label <- as.character(data$label)

  meta <- list(
    image = as.character(image)[1],
    imgWidth = as.numeric(img_width)[1],
    imgHeight = as.numeric(img_height)[1]
  )
  # Left out when not given, so the browser derives it from the spacing.
  if (!is.null(spot_diameter)) meta$spotDiameter <- as.numeric(spot_diameter)
  # I() so a single level or colour still crosses as a JSON array.
  if (!is.null(levels)) meta$levels <- I(as.character(levels))
  if (!is.null(colors)) meta$colors <- I(bv_colour(as.character(colors)))
  if (levels_given && !is.null(colors) &&
        length(levels) != length(colors)) {
    stop("`colors` must have one entry per level.", call. = FALSE)
  }

  options <- list(
    colorMode = color_mode,
    colormap = colormap,
    spotScale = spot_scale,
    spotOpacity = spot_opacity,
    imageOpacity = image_opacity,
    showImage = show_image,
    showLegend = show_legend
  )
  if (!is.null(theme)) options$theme <- theme

  plotomics_widget(
    "spatial", columns,
    meta = meta,
    options = options,
    width = width, height = height, element_id = element_id
  )
}

#' Shiny bindings for spatial
#'
#' Output and render functions that put a [spatial()] widget in a Shiny app or
#' an interactive R Markdown or Quarto document.
#'
#' @param output_id Output variable to read from.
#' @param width,height Element size, passed to
#'   [htmlwidgets::shinyWidgetOutput()].
#' @param expr An expression that generates a [spatial()] widget.
#' @param env The environment in which to evaluate `expr`.
#' @param quoted Whether `expr` is already quoted. Defaults to `FALSE`.
#' @return `spatialOutput()` returns a Shiny output UI element;
#'   `renderSpatial()` returns a Shiny render function.
#' @examples
#' if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
#'   # The image is a drawn stand-in, built as a data URI so the app needs
#'   # no file. A real app puts its image in the app's www/ folder and
#'   # passes the file name, such as "tissue.png", without "www/".
#'   svg <- paste0(
#'     "<svg xmlns='http://www.w3.org/2000/svg' width='600' height='600'>",
#'     "<rect width='600' height='600' fill='#F4ECF0'/>",
#'     "<ellipse cx='300' cy='260' rx='230' ry='190' fill='#D9A9C4'/>",
#'     "</svg>"
#'   )
#'   tissue <- paste0(
#'     "data:image/svg+xml,", utils::URLencode(svg, reserved = TRUE)
#'   )
#'   ui <- shiny::fluidPage(spatialOutput("sp"))
#'   server <- function(input, output) {
#'     output$sp <- renderSpatial({
#'       spots <- data.frame(
#'         x = runif(50, 0, 600),
#'         y = runif(50, 0, 600),
#'         color = rnorm(50)
#'       )
#'       spatial(spots, image = tissue, img_width = 600,
#'               img_height = 600, spot_diameter = 12)
#'     })
#'   }
#'   shiny::shinyApp(ui, server)
#' }
#' @name spatial-shiny
#' @export
spatialOutput <- function(output_id, width = "100%", height = "560px") {
  htmlwidgets::shinyWidgetOutput(output_id, "spatial", width, height,
    package = "plotomics"
  )
}

#' @rdname spatial-shiny
#' @export
renderSpatial <- function(expr, env = parent.frame(), quoted = FALSE) {
  if (!quoted) {
    expr <- substitute(expr)
  }
  htmlwidgets::shinyRenderWidget(expr, spatialOutput, env, quoted = TRUE)
}
