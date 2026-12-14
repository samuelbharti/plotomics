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
#' A drag draws a lasso round spots and selects them, a click selects the spot
#' under the pointer, and a click on no spot or a double-click clears the
#' selection. Selected spots keep their colours and the others fade.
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
#'   centres: times `scale_factor`, they are pixel coordinates on the image.
#'   Optional `color` (character or numeric) and `label` (tooltip text)
#'   columns.
#' @param image The tissue image: the path of a local image file (PNG, JPEG,
#'   GIF, WebP, BMP or SVG), which is read and sent with the widget, or a URL
#'   the browser fetches. A path to no file is sent as a URL, so a Shiny app
#'   can name a file in its `www/` folder. `NULL` (the default) draws the
#'   spots on a plain panel. When the image cannot be loaded, the plot says
#'   so and draws the spots without it.
#' @param img_width,img_height Size of the image in pixels. `NULL` (the
#'   default) takes its natural size once it loads, and until then, or with
#'   no image, fits the spots.
#' @param scale_factor Image pixels per unit of `x` and `y`, such as the
#'   `tissue_lowres_scalef` of a Visium slide drawn over its low-resolution
#'   image. 1 (the default) when the spots are in image pixels already.
#' @param spot_diameter Spot diameter in the units of `x` and `y`. `NULL` (the
#'   default) takes the median distance from a spot to its nearest neighbour,
#'   so neighbouring spots touch.
#' @param levels,colors Character vectors fixing the categorical order and
#'   colours. `NULL` takes the levels of a factor `color`, else the distinct
#'   values (text in natural order, "2" before "10"; numbers by value), and the
#'   theme palette. When `levels` is given, `colors` needs one entry per level,
#'   and without `levels` at least one per level. Values of `color` missing
#'   from `levels`, as a difference in case makes them, follow the given
#'   levels in natural order, in palette colours, and a warning names them. A
#'   missing `color` is drawn grey and keyed "NA", and a spot with a missing
#'   `x` or `y` is not drawn.
#' @param color_mode `"auto"` (detect from the column type), `"categorical"` or
#'   `"continuous"`.
#' @param colormap Colour ramp for continuous colouring: `"viridis"`,
#'   `"rdbu"`, `"ltc"` (an earthy teal to sand to rust sequential ramp) or
#'   `"ltcdiv"` (its diverging counterpart, neutral cream at the midpoint).
#' @param vmin,vmax Low and high ends of the continuous colour range. `NULL`
#'   (the default) takes the range of the values, and with a diverging
#'   colormap (`"rdbu"`, `"ltcdiv"`) a range symmetric about `vcenter`. A value
#'   past an end takes the colour of that end.
#' @param vcenter The value a diverging colormap puts at its neutral middle.
#'   The automatic range is symmetric about it, and a `vmin` or `vmax` given
#'   alone is mirrored about it. `NULL` (the default) is 0. It changes nothing
#'   with a sequential colormap, or when both `vmin` and `vmax` are given.
#' @param high_on_top With continuous colour, draw the spots with higher
#'   values over those with lower ones. `FALSE` draws them in row order.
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
#'   the default, in a column right of the tissue; `"top"` or `"bottom"`, in
#'   rows above or under them; `"none"`; or `"data"`, each category's name
#'   on the tissue at the centre of its spots (the median of their `x` and `y`),
#'   with a halo in the background colour. A category with under 0.2 percent
#'   of the spots gets no name, and a name that would overlap the name of a
#'   category with more spots moves aside, or is left out when there is no
#'   room. The colour bar of a numeric `color` stays at the right for every
#'   position but `"none"`. Hovering a legend entry or a spot fades the
#'   other categories, and a click on an entry keeps that until a second
#'   click on it, a click on empty space or new data.
#' @param title,subtitle,caption Optional text around the plot, each a
#'   single string. The title goes at the top left in semibold, and the
#'   subtitle under it in a muted colour, on up to two lines. The caption goes
#'   at the bottom left in a smaller muted font, such as for the source of the
#'   data. The plot takes the height they leave, and the PNG and SVG exports
#'   keep them. `NULL` or `NA`, the default, draws none.
#' @return An `htmlwidget` object.
#' @example man-roxygen/ex-tissue.R
#' @examples
#'
#' set.seed(1)
#' section <- generate_spots()
#' spots <- section$spots
#' df <- data.frame(
#'   x = spots$x,
#'   y = spots$y,
#'   color = spots$layer,
#'   label = spots$barcode
#' )
#' # section$image is a drawn stand-in for the histology. A real slide
#' # passes the path or URL of its image. Spots 55 um wide at 0.1 px per um
#' # are 5.5 px wide.
#' spatial(df,
#'   image = section$image, img_width = 600, img_height = 600,
#'   spot_diameter = 5.5,
#'   title = "Layers of a cortex section",
#'   subtitle = "generated data, 2,618 spots on a Visium-like grid"
#' )
#'
#' # The same spots coloured by MBP, a gene of the white matter.
#' df$color <- spots$MBP
#' spatial(df,
#'   image = section$image, img_width = 600, img_height = 600,
#'   spot_diameter = 5.5,
#'   title = "MBP expression",
#'   subtitle = "generated data, log-normalised counts of 2,618 spots"
#' )
#' @export
spatial <- function(data,
                    image = NULL,
                    img_width = NULL,
                    img_height = NULL,
                    scale_factor = 1,
                    spot_diameter = NULL,
                    levels = NULL,
                    colors = NULL,
                    color_mode = c("auto", "categorical", "continuous"),
                    colormap = c("viridis", "rdbu", "ltc", "ltcdiv"),
                    vmin = NULL,
                    vmax = NULL,
                    vcenter = NULL,
                    high_on_top = TRUE,
                    spot_scale = 1,
                    spot_opacity = 0.85,
                    image_opacity = 1,
                    show_image = TRUE,
                    show_legend = TRUE,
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
  bv_require_nonempty(nrow(data), "data")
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
  image <- bv_image_source(image)
  if (is.null(img_width) != is.null(img_height)) {
    stop("`img_width` and `img_height` have to be given together.",
      call. = FALSE
    )
  }
  positive <- function(v) {
    is.numeric(v) && !is.factor(v) && length(v) == 1L && is.finite(v) &&
      v > 0
  }
  if (!is.null(img_width) && !(positive(img_width) && positive(img_height))) {
    stop("`img_width` and `img_height` have to be positive numbers.",
      call. = FALSE
    )
  }
  if (!positive(scale_factor)) {
    stop("`scale_factor` has to be a single positive number.", call. = FALSE)
  }
  high_on_top <- bv_require_flag(high_on_top, "high_on_top")
  vmin <- bv_optional_number(vmin, "vmin")
  vmax <- bv_optional_number(vmax, "vmax")
  vcenter <- bv_optional_number(vcenter, "vcenter")
  if (!is.null(spot_diameter) &&
        (!is.numeric(spot_diameter) || length(spot_diameter) != 1L ||
           !is.finite(spot_diameter) || spot_diameter <= 0)) {
    stop(
      "`spot_diameter` must be a positive number, or NULL to take it from ",
      "the spot spacing.",
      call. = FALSE
    )
  }

  # [[ ]] reads a column by its exact name: `$` would take `x_umap` for a
  # missing `x`.
  x <- bv_require_numeric(data[["x"]], "x")
  y <- bv_require_numeric(data[["y"]], "y")
  bv_check_finite(x, "x")
  bv_check_finite(y, "y")

  columns <- list(x = x, y = y)
  levels_given <- !is.null(levels)
  if ("color" %in% names(data)) {
    color <- data[["color"]]
    columns$color <- if (is.numeric(color)) {
      as.numeric(color)
    } else {
      as.character(color)
    }
    # Numbers drawn on a colour ramp warn about a missing or infinite value,
    # as in Python; numbers read as categories key it "NA".
    if (is.numeric(color) && color_mode != "categorical") {
      bv_check_finite(columns$color, "color")
    }
    # Levels not given: a factor states them (as in embedding()), else the
    # browser takes the distinct values. `colors` then needs at least one
    # entry per level; extra entries are not used.
    if (!levels_given && is.factor(color)) {
      levels <- levels(color)
    }
    # Given levels that leave out values of `color` (a difference in case,
    # say): the browser puts those after them, and says so here.
    if (levels_given && (!is.numeric(color) || color_mode == "categorical")) {
      absent <- setdiff(
        unique(columns$color[!is.na(columns$color)]),
        as.character(levels)
      )
      if (length(absent) > 0L) {
        warning(sprintf(
          "`levels` leaves out %d value(s) of `color`: %s. They follow the given levels.",
          length(absent), paste(utils::head(absent, 10L), collapse = ", ")
        ), call. = FALSE)
      }
    }
    if (!levels_given && !is.null(colors) && !is.numeric(color)) {
      n_levels <- if (is.factor(color)) {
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
  if ("label" %in% names(data)) {
    columns$label <- as.character(data[["label"]])
  }

  meta <- list(scaleFactor = as.numeric(scale_factor))
  # Left out when not given: no image draws the spots on a plain panel,
  # and no size takes the image's own, or the extent of the spots.
  if (!is.null(image)) meta$image <- image
  if (!is.null(img_width)) {
    meta$imgWidth <- as.numeric(img_width)
    meta$imgHeight <- as.numeric(img_height)
  }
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
    highOnTop = high_on_top,
    spotScale = spot_scale,
    spotOpacity = spot_opacity,
    imageOpacity = image_opacity,
    showImage = show_image,
    showLegend = show_legend,
    legendPosition = legend_position
  )
  # Left out when NULL, so the browser takes them from the data.
  options$vmin <- vmin
  options$vmax <- vmax
  options$vcenter <- vcenter
  if (!is.null(theme)) options$theme <- theme
  keys <- bv_link_key_column(data, link_key)
  if (!is.null(keys)) {
    columns$key <- keys
    options$linkKey <- "key"
  }
  options$linkGroup <- bv_link_group(link_group)

  options <- bv_titles(options, title, subtitle, caption)
  plotomics_widget(
    "spatial", columns,
    meta = meta,
    options = options,
    width = width, height = height, element_id = element_id
  )
}

#' The tissue image as the browser takes it
#'
#' A URL, or a path to no file, goes as it is. A local image file is read and
#' sent as a base64 data URL, so the widget carries it with it.
#'
#' @param image The `image` argument.
#' @return `NULL`, or the URL to send.
#' @keywords internal
#' @noRd
bv_image_source <- function(image) {
  if (is.null(image)) {
    return(NULL)
  }
  if (!is.character(image) || length(image) != 1L || is.na(image) ||
        !nzchar(image)) {
    stop(
      "`image` has to be a URL, the path of an image file, or NULL.",
      call. = FALSE
    )
  }
  url <- grepl("^(https?:|data:|blob:|//)", image, ignore.case = TRUE)
  if (url || !file.exists(image) || dir.exists(image)) {
    return(image)
  }
  bytes <- readBin(image, "raw", n = file.size(image))
  paste0("data:", bv_image_type(bytes, image), ";base64,", bv_base64(bytes))
}

#' The media type of an image file, from its first bytes
#'
#' @param bytes The file's bytes.
#' @param path The file's path, for SVG (text) and the error message.
#' @return A media type such as `"image/png"`.
#' @keywords internal
#' @noRd
bv_image_type <- function(bytes, path) {
  starts <- function(sig, at = 0L) {
    length(bytes) >= at + length(sig) &&
      all(bytes[at + seq_along(sig)] == sig)
  }
  if (starts(as.raw(c(0x89, 0x50, 0x4e, 0x47)))) return("image/png")
  if (starts(as.raw(c(0xff, 0xd8, 0xff)))) return("image/jpeg")
  if (starts(charToRaw("GIF8"))) return("image/gif")
  if (starts(charToRaw("RIFF")) && starts(charToRaw("WEBP"), 8L)) {
    return("image/webp")
  }
  if (starts(charToRaw("BM"))) return("image/bmp")
  if (grepl("\\.svg$", path, ignore.case = TRUE)) return("image/svg+xml")
  stop(sprintf(
    "`image` has to be a PNG, JPEG, GIF, WebP, BMP or SVG file; %s is none of them.",
    basename(path)
  ), call. = FALSE)
}

#' Base64 text of raw bytes, as a data URL holds them
#'
#' @param bytes A raw vector.
#' @return One string.
#' @keywords internal
#' @noRd
bv_base64 <- function(bytes) {
  n <- length(bytes)
  if (n == 0L) {
    return("")
  }
  chars <- c(LETTERS, letters, 0:9, "+", "/")
  pad <- (3L - n %% 3L) %% 3L
  m <- matrix(c(as.integer(bytes), integer(pad)), nrow = 3L)
  v <- m[1L, ] * 65536L + m[2L, ] * 256L + m[3L, ]
  idx <- rbind(v %/% 262144L, (v %/% 4096L) %% 64L, (v %/% 64L) %% 64L, v %% 64L)
  out <- chars[as.vector(idx) + 1L]
  if (pad > 0L) out[length(out) - seq_len(pad) + 1L] <- "="
  paste(out, collapse = "")
}

#' Shiny bindings for spatial
#'
#' Output and render functions that put a [spatial()] widget in a Shiny app or
#' an interactive R Markdown or Quarto document.
#'
#' In a Shiny app, the selected spots go back to the server as
#' `input$<output_id>_selected`: a 0-based integer vector of their rows in
#' `data`. A drag draws a lasso round spots, and a click selects the spot
#' under the pointer. For example, `spatialOutput("tissue")` fills
#' `input$tissue_selected`. The value updates after every selection and is
#' `NULL` until the first one. A double-click clears the selection. A
#' selection the plot takes from its link group (see [link_plots()]) goes
#' there too.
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
