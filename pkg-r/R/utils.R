# Default height in px of each plot, the same in R, Shiny and Python. It
# applies where the page does not set the size: R Markdown, Quarto, Shiny
# and Jupyter. The RStudio viewer and a browser fill the window.
plotomics_heights <- c(
  clustermap = 560, dotplot = 560, embedding = 480, genome = 420,
  heatmap = 480, hic = 480, igv = 480, karyotype = 560, km = 520,
  lollipop = 440, network = 480, oncoplot = 560, profile = 380,
  spatial = 560, treemap = 480, upset = 520, violin = 560, volcano = 480
)

plotomics_height <- function(name) {
  h <- plotomics_heights[name]
  if (is.na(h)) 480 else unname(h)
}

# The named colours of CSS (CSS Color Module Level 4), in lower case. The
# browser reads these names as CSS defines them. Every other colour name R
# knows, such as "grey20" or "steelblue4", is sent as its hex value; see
# bv_colour().
bv_css_colours <- c(
  "aliceblue", "antiquewhite", "aqua", "aquamarine", "azure", "beige",
  "bisque", "black", "blanchedalmond", "blue", "blueviolet", "brown",
  "burlywood", "cadetblue", "chartreuse", "chocolate", "coral",
  "cornflowerblue", "cornsilk", "crimson", "cyan", "darkblue", "darkcyan",
  "darkgoldenrod", "darkgray", "darkgreen", "darkgrey", "darkkhaki",
  "darkmagenta", "darkolivegreen", "darkorange", "darkorchid", "darkred",
  "darksalmon", "darkseagreen", "darkslateblue", "darkslategray",
  "darkslategrey", "darkturquoise", "darkviolet", "deeppink", "deepskyblue",
  "dimgray", "dimgrey", "dodgerblue", "firebrick", "floralwhite",
  "forestgreen", "fuchsia", "gainsboro", "ghostwhite", "gold", "goldenrod",
  "gray", "green", "greenyellow", "grey", "honeydew", "hotpink", "indianred",
  "indigo", "ivory", "khaki", "lavender", "lavenderblush", "lawngreen",
  "lemonchiffon", "lightblue", "lightcoral", "lightcyan",
  "lightgoldenrodyellow", "lightgray", "lightgreen", "lightgrey", "lightpink",
  "lightsalmon", "lightseagreen", "lightskyblue", "lightslategray",
  "lightslategrey", "lightsteelblue", "lightyellow", "lime", "limegreen",
  "linen", "magenta", "maroon", "mediumaquamarine", "mediumblue",
  "mediumorchid", "mediumpurple", "mediumseagreen", "mediumslateblue",
  "mediumspringgreen", "mediumturquoise", "mediumvioletred", "midnightblue",
  "mintcream", "mistyrose", "moccasin", "navajowhite", "navy", "oldlace",
  "olive", "olivedrab", "orange", "orangered", "orchid", "palegoldenrod",
  "palegreen", "paleturquoise", "palevioletred", "papayawhip", "peachpuff",
  "peru", "pink", "plum", "powderblue", "purple", "rebeccapurple", "red",
  "rosybrown", "royalblue", "saddlebrown", "salmon", "sandybrown", "seagreen",
  "seashell", "sienna", "silver", "skyblue", "slateblue", "slategray",
  "slategrey", "snow", "springgreen", "steelblue", "tan", "teal", "thistle",
  "tomato", "turquoise", "violet", "wheat", "white", "whitesmoke", "yellow",
  "yellowgreen"
)

#' Colours as the browser reads them
#'
#' R knows colour names that CSS does not, such as "grey20", "grey50",
#' "steelblue4" and "firebrick3". The browser cannot read them, so the plot
#' left out the marks in such a colour. Each such name is sent as its hex
#' value from [grDevices::col2rgb()], with its alpha when it has one, as
#' "#RRGGBBAA". Everything else is kept as given: hex colours, the names
#' CSS knows (so "green" stays the CSS green, #008000, where R's is
#' #00FF00), `var()`, `rgb()`, `hsl()` and the other colour functions,
#' "none", "transparent", `NA` and `NULL`. A name neither knows is kept too,
#' and the browser names it in a console warning.
#'
#' @param x A character vector, a factor or a list of colours. Names and
#'   `NA` are kept, and any other value comes back as given.
#' @return `x`, each R colour name CSS lacks replaced by its hex value.
#' @keywords internal
#' @noRd
bv_colour <- function(x) {
  if (is.null(x)) return(x)
  if (is.list(x)) return(lapply(x, bv_colour))
  if (is.factor(x)) x <- as.character(x)
  if (!is.character(x)) return(x)
  keep <- c(bv_css_colours, "none", "transparent", "currentcolor")
  word <- !is.na(x) & grepl("^[A-Za-z][A-Za-z0-9 ]*$", x) &
    !(tolower(x) %in% keep)
  for (i in which(word)) {
    rgba <- tryCatch(
      grDevices::col2rgb(x[[i]], alpha = TRUE),
      error = function(e) NULL
    )
    if (is.null(rgba)) next
    hex <- grDevices::rgb(rgba[1L], rgba[2L], rgba[3L], maxColorValue = 255)
    if (rgba[4L] < 255) hex <- paste0(hex, sprintf("%02X", rgba[4L]))
    x[[i]] <- hex
  }
  x
}

#' The colours of a theme as the browser reads them
#'
#' Applies [bv_colour()] to every entry of a theme but `fontFamily`,
#' `fontSize` and `padding`: the background, foreground, muted, grid and
#' axis colours, and each colour of a palette such as `categorical`.
#'
#' @param theme The `theme` option: a list or a named vector, or `NULL`.
#' @return `theme`, its colours converted.
#' @keywords internal
#' @noRd
bv_theme_colours <- function(theme) {
  if (is.null(theme) || is.null(names(theme))) return(theme)
  keys <- setdiff(names(theme), c("", "fontFamily", "fontSize", "padding"))
  if (is.atomic(theme)) {
    theme[keys] <- bv_colour(theme[keys])
    return(theme)
  }
  for (k in keys) {
    if (!is.null(theme[[k]])) theme[[k]] <- bv_colour(theme[[k]])
  }
  theme
}

#' Construct a plotomics htmlwidget
#'
#' Internal helper shared by every component constructor. It assembles the
#' `list(data = list(columns, meta), options)` payload that the JavaScript
#' runtime (`window.plotomics`) expects and hands it to [htmlwidgets::createWidget()].
#' The per-component binding (`inst/htmlwidgets/<name>.js`) and its bundled JS
#' dependency (`inst/htmlwidgets/<name>.yaml`) are picked up automatically by
#' name. Just before the widget is written out, large numeric vectors move
#' into a binary buffer; see `bv_binary_payload()`.
#'
#' @param name Component name. It has to match the JS factory registered under
#'   `window.plotomics` and the binding and yaml file names.
#' @param columns Named list of equal-length column vectors.
#' @param meta Named list of scalar metadata (labels, level names, ...).
#' @param options Named list of component options (camelCase keys).
#' @param width,height Optional widget dimensions.
#' @param element_id Optional explicit DOM id.
#' @param array_meta,array_options Names of `meta` and `options` entries that
#'   the JavaScript reads as arrays. They stay JSON arrays at any length; see
#'   [bv_keep_arrays()].
#' @return An object of class `htmlwidget`.
#' @keywords internal
#' @noRd
plotomics_widget <- function(name, columns, meta = list(), options = list(),
                          width = NULL, height = NULL, element_id = NULL,
                          array_meta = character(),
                          array_options = character()) {
  # A colour name R knows and CSS lacks, such as "grey20", is sent as hex.
  if (!is.null(options$theme)) {
    options$theme <- bv_theme_colours(options$theme)
  }
  x <- list(
    data = list(columns = columns, meta = meta),
    options = bv_theme_padding(options)
  )

  htmlwidgets::createWidget(
    name = name,
    x = x,
    width = width,
    height = height,
    package = "plotomics",
    elementId = element_id,
    preRenderHook = function(widget) {
      widget <- bv_keep_arrays(widget, array_meta, array_options)
      widget$x <- bv_binary_payload(widget$x, name)
      widget
    },
    sizingPolicy = htmlwidgets::sizingPolicy(
      browser.fill = TRUE,
      viewer.fill = TRUE,
      knitr.figure = FALSE,
      defaultWidth = "100%",
      defaultHeight = plotomics_height(name),
      padding = 0
    )
  )
}

#' Keep the vectors the JavaScript reads as arrays as JSON arrays
#'
#' htmlwidgets serialises the payload with `auto_unbox = TRUE`, so a vector of
#' length 1 reaches the browser as a bare value: a one-row data frame sends
#' `"x":2` and a single class sends `"classes":"missense"`. The JavaScript then
#' reads the length of a number, or a string one character at a time. Every
#' data column is an array to the JavaScript, and so are the `meta` and
#' `options` entries named by the component, and `theme$categorical`. This
#' marks each of them with [I()] just before the widget is serialised, so the
#' payload a test or a user inspects stays as it was built. The theme is
#' shaped by `bv_theme_json()`.
#'
#' @param widget The widget passed to the `preRenderHook`.
#' @param array_meta,array_options Names of the `meta` and `options` entries to
#'   keep as arrays.
#' @return The widget with those entries marked.
#' @keywords internal
#' @noRd
bv_keep_arrays <- function(widget, array_meta = character(),
                           array_options = character()) {
  x <- widget$x
  x$data$columns <- lapply(x$data$columns, bv_as_array)
  for (k in intersect(array_meta, names(x$data$meta))) {
    x$data$meta[[k]] <- bv_as_array(x$data$meta[[k]])
  }
  for (k in intersect(array_options, names(x$options))) {
    x$options[[k]] <- bv_as_array(x$options[[k]])
  }
  if (!is.null(x$options$theme)) {
    x$options$theme <- bv_theme_json(x$options$theme)
  }
  widget$x <- x
  widget
}

#' Columns sent at full precision
#'
#' The data columns, and the `meta` entries, that Python sends as float64,
#' by plot. R sends them as float64 too, so a value in a tooltip reads the
#' same from both. Every other numeric column goes as float32 where its
#' values keep their meaning in float32, as Python sends them; see
#' `bv_binary_vector()`.
#' @noRd
bv_binary_float64 <- list(
  embedding = "color",
  fishplot = "fraction",
  km = "risk",
  profile = "value",
  spatial = "color",
  treemap = "value",
  upset = c("size", "setSizes"),
  violin = c("grid", "grids", "median")
)

#' The `meta` entries that may be sent as binary
#'
#' The browser reads these as any list of numbers, a typed array as well as
#' a plain array. Every other `meta` entry stays JSON, since some of them
#' are read only as plain arrays.
#' @noRd
bv_binary_meta <- list(
  upset = c("membership", "setSizes"),
  violin = c("grid", "grids", "density", "median")
)

#' The fewest values a vector needs to be sent as binary
#'
#' Below this length a vector is sent as JSON text. R writes a few hundred
#' numbers as JSON faster than as bytes, the bytes would save a few kB at
#' most, and the payload stays easy to read.
#' @noRd
bv_binary_min <- 1000L

#' Send large vectors of a payload as binary
#'
#' JSON writes each number as up to 16 digits of text: 500,000 points of an
#' embedding make 24 MB that R takes seconds to write. Python sends the same
#' numbers as bytes. This does the same for R: each numeric data column, and
#' each `meta` entry named in `bv_binary_meta`, of `min_length` values or
#' more is written as little-endian bytes (see `bv_binary_vector()`), and a
#' text column with many repeats as numbered levels. The bytes of all of
#' them go end to end, each starting at a multiple of 8 bytes, into one
#' base64 string, `x$buffer`. `x$schema` says where each one starts, as the `BufferSchema`
#' of the Python path does, in three lists: `columns`, `meta` and `text`.
#' The browser decodes them before the plot sees the data, so the plot gets
#' the same values as from JSON, as typed arrays.
#'
#' `options(plotomics.binary = FALSE)` sends everything as JSON text.
#'
#' @param x The widget payload, `list(data = list(columns, meta), options)`.
#' @param name The plot, a name in `bv_binary_float64` and `bv_binary_meta`.
#' @param min_length The fewest values a vector needs to be sent as binary.
#' @return `x`, with `buffer` and `schema` when anything went as binary, and
#'   those vectors taken out of `x$data`.
#' @keywords internal
#' @noRd
bv_binary_payload <- function(x, name, min_length = bv_binary_min) {
  if (isFALSE(getOption("plotomics.binary", TRUE))) {
    return(x)
  }
  wide <- bv_binary_float64[[name]]
  parts <- list()
  schema <- list(columns = list(), meta = list(), text = list())
  offset <- 0
  add <- function(section, key, enc) {
    pad <- (8 - offset %% 8) %% 8
    if (pad > 0) parts[[length(parts) + 1L]] <<- raw(pad)
    offset <<- offset + pad
    spec <- list(
      name = key, dtype = enc$dtype, length = enc$length,
      byteOffset = offset
    )
    if (!is.null(enc$levels)) spec$levels <- I(enc$levels)
    schema[[section]][[length(schema[[section]]) + 1L]] <<- spec
    parts[[length(parts) + 1L]] <<- enc$bytes
    offset <<- offset + length(enc$bytes)
  }
  for (key in names(x$data$columns)) {
    enc <- bv_binary_vector(x$data$columns[[key]], min_length, key %in% wide)
    if (is.null(enc)) next
    add(if (is.null(enc$levels)) "columns" else "text", key, enc)
    x$data$columns[[key]] <- NULL
  }
  for (key in intersect(bv_binary_meta[[name]], names(x$data$meta))) {
    v <- x$data$meta[[key]]
    if (!is.numeric(v)) next
    enc <- bv_binary_vector(v, min_length, key %in% wide)
    if (is.null(enc)) next
    add("meta", key, enc)
    x$data$meta[[key]] <- NULL
  }
  if (length(parts) == 0L) {
    return(x)
  }
  # With every column sent as binary, `columns` still goes as an object, {}.
  if (length(x$data$columns) == 0L) {
    x$data$columns <- structure(list(), names = character())
  }
  x$buffer <- gsub("\n", "", jsonlite::base64_enc(unlist(parts)), fixed = TRUE)
  x$schema <- schema
  x
}

#' One vector as little-endian bytes
#'
#' Numbers keep what JSON gives them, and what Python gives the same
#' column:
#'
#' - Whole numbers (an integer vector) go as uint8, int16 or int32, the
#'   smallest that holds them, so they arrive exact.
#' - Other numbers go as float32, as Python sends most columns, unless
#'   `wide` is `TRUE` or float32 would change what a value means: a value
#'   too small for float32 to hold at full precision (below about 1.2e-38,
#'   such as a p-value of 1e-300, which would become 0), too large for it
#'   (past about 3.4e38), or a whole number past 2^24 (16,777,216), such as
#'   a genomic position, which float32 would round to another whole number.
#'   Then the vector goes as float64, which holds every R number.
#' - A missing value (`NA` or `NaN`) and an infinite one go as NaN. JSON
#'   sends all four as null, and the plots read null and NaN alike.
#'
#' Text, a character vector or a factor, goes as numbered levels when the
#' vector has at least two values for each distinct one: each value is the
#' number of its level, from 1, with 0 for `NA`. The browser turns them back
#' into text, `NA` into null.
#'
#' Anything else stays JSON: a vector shorter than `min_length`, a matrix,
#' logical values, and a vector with a class such as `Date`.
#'
#' @param v A vector.
#' @param min_length The fewest values a vector needs to be sent as binary.
#' @param wide Send numbers as float64 whatever their values.
#' @return `NULL` to keep `v` as JSON, else a list of `bytes` (raw),
#'   `dtype`, `length` and, for text, `levels`.
#' @keywords internal
#' @noRd
bv_binary_vector <- function(v, min_length = bv_binary_min, wide = FALSE) {
  n <- length(v)
  if (n == 0L || n < min_length || !is.null(dim(v))) {
    return(NULL)
  }
  if (is.factor(v) || (is.character(v) &&
    all(oldClass(v) %in% "AsIs"))) {
    return(bv_binary_text(v))
  }
  if (!all(oldClass(v) %in% "AsIs") || !is.numeric(v)) {
    return(NULL)
  }
  v <- unclass(v)
  attributes(v) <- NULL
  if (is.integer(v) && !anyNA(v)) {
    r <- range(v)
    dtype <- if (r[1] >= 0L && r[2] <= 255L) {
      "uint8"
    } else if (r[1] >= -32768L && r[2] <= 32767L) {
      "int16"
    } else {
      "int32"
    }
    size <- c(uint8 = 1L, int16 = 2L, int32 = 4L)[[dtype]]
    return(list(
      bytes = writeBin(v, raw(), size = size, endian = "little"),
      dtype = dtype, length = n
    ))
  }
  v <- as.double(v)
  ok <- is.finite(v)
  if (!all(ok)) v[!ok] <- NaN
  dtype <- if (wide || !bv_fits_float32(v, ok)) "float64" else "float32"
  list(
    bytes = writeBin(v, raw(), size = if (dtype == "float32") 4L else 8L,
                     endian = "little"),
    dtype = dtype, length = n
  )
}

#' Whether float32 keeps the meaning of every value
#'
#' float32 keeps about 7 significant digits of a number from about 1.2e-38
#' to 3.4e38, and every whole number up to 2^24. That is the precision
#' Python sends most columns at. A value outside that range, or a whole
#' number past 2^24, needs float64.
#'
#' @param v A double vector.
#' @param ok Which values of `v` are finite.
#' @noRd
bv_fits_float32 <- function(v, ok = is.finite(v)) {
  if (!any(ok)) {
    return(TRUE)
  }
  a <- abs(v[ok])
  top <- max(a)
  if (top >= 3.4028234663852886e38) {
    return(FALSE)
  }
  if (min(a[a > 0], Inf) < 1.1754943508222875e-38) {
    return(FALSE)
  }
  if (top > 16777216) {
    big <- v[ok][a > 16777216]
    if (any(big == trunc(big))) {
      return(FALSE)
    }
  }
  TRUE
}

#' Text as numbered levels
#'
#' @param v A character vector or a factor.
#' @return `NULL` when the vector has fewer than two values for each
#'   distinct one, else a list of `bytes`, `dtype`, `length` and `levels`.
#' @noRd
bv_binary_text <- function(v) {
  n <- length(v)
  if (is.factor(v)) {
    levels <- levels(v)
  } else {
    v <- as.character(v)
    levels <- unique(v)
    levels <- levels[!is.na(levels)]
  }
  if (length(levels) * 2L > n) {
    return(NULL)
  }
  codes <- if (is.factor(v)) as.integer(v) else match(v, levels)
  codes[is.na(codes)] <- 0L
  k <- length(levels)
  dtype <- if (k <= 255L) "uint8" else if (k <= 65535L) "uint16" else "int32"
  size <- c(uint8 = 1L, uint16 = 2L, int32 = 4L)[[dtype]]
  list(
    bytes = writeBin(codes, raw(), size = size, endian = "little"),
    dtype = dtype, length = n, levels = as.character(levels)
  )
}

#' Shape a theme for the browser
#'
#' jsonlite sends a named vector as a JSON object, which the JavaScript does
#' not read as a colour, a number or a palette. A palette in
#' `theme$categorical` with names, such as `c(T = "#ff0000", B = "#0000ff")`,
#' would reach the browser as an object, and the plot would fall back to its
#' default palette without a word. So the palette is sent as its colours in
#' the order given, as an array, and every other entry loses its names too.
#' `theme$padding` keeps its shape, set by `bv_theme_padding()`. A theme
#' given as a named vector becomes a list of its entries.
#'
#' @param theme The `theme` option.
#' @return The theme, ready to serialise.
#' @keywords internal
#' @noRd
bv_theme_json <- function(theme) {
  if (is.atomic(theme) && !is.null(names(theme))) {
    theme <- as.list(theme)
  }
  if (!is.list(theme)) {
    return(theme)
  }
  for (k in setdiff(names(theme), c("", "padding"))) {
    v <- theme[[k]]
    if (k == "categorical") {
      if (is.list(v)) v <- unlist(v, use.names = FALSE)
      theme[[k]] <- bv_as_array(unname(v))
    } else if (is.atomic(v) && !is.null(names(v))) {
      theme[[k]] <- unname(v)
    }
  }
  theme
}

#' Check the theme padding and shape it for the browser
#'
#' `theme$padding` is the space in px between the edge of the widget and
#' the plot. A single number of 0 or more sets all four sides and is sent as
#' a JSON number. Numbers named from `top`, `right`, `bottom` and `left`, as
#' a named vector or a named list, set those sides and are sent as a JSON
#' object; jsonlite would drop the names of a vector. Anything else (a
#' negative number, `NA`, `NaN`, `Inf`, text, or another name) is an error,
#' the one Python raises too.
#'
#' @param options Named list of component options.
#' @return `options`, with `theme$padding` as a number or a named list.
#' @keywords internal
#' @noRd
bv_theme_padding <- function(options) {
  theme <- options[["theme"]]
  if (!is.list(theme) || is.null(theme[["padding"]])) {
    return(options)
  }
  options$theme$padding <- bv_padding(theme[["padding"]])
  options
}

#' A padding value as a number or a named list of numbers
#' @noRd
bv_padding <- function(padding) {
  ok <- function(v) {
    is.numeric(v) && !is.factor(v) && length(v) == 1L && is.finite(v) &&
      v >= 0
  }
  nms <- names(padding)
  if (is.null(nms) && !is.list(padding) && ok(padding)) {
    return(as.numeric(padding))
  }
  sides <- if (is.list(padding)) {
    padding
  } else if (is.numeric(padding) && !is.factor(padding)) {
    as.list(padding)
  }
  if (length(sides) > 0L && !is.null(nms) &&
    all(nms %in% c("top", "right", "bottom", "left")) &&
    !anyDuplicated(nms) && all(vapply(sides, ok, logical(1)))) {
    return(lapply(sides, as.numeric))
  }
  stop(
    "`theme$padding` has to be a number of 0 or more, or a named list of ",
    "them with names from top, right, bottom and left.",
    call. = FALSE
  )
}

#' Mark an atomic vector with I() so it serialises as a JSON array
#' @noRd
bv_as_array <- function(v) {
  if (is.null(v) || !is.atomic(v) || inherits(v, "AsIs")) v else I(v)
}

#' Distinct text values in code point order
#'
#' `sort()` orders text by the collation of the locale R runs in, so the
#' same data can sort differently on two machines, and differently from
#' Python's `sorted()`. The radix method sorts in the C locale, which for
#' UTF-8 text is code point order: the order Python uses.
#'
#' @param x A character vector.
#' @return The distinct values of `x`, NA left out, in code point order.
#' @keywords internal
#' @noRd
bv_sort_text <- function(x) {
  sort(unique(x), method = "radix")
}

#' Colours in the order of the levels
#'
#' The browser gives level i the colour i. Named colours are put in level
#' order by name, so a named vector in any order colours the right levels;
#' each level needs one, and a name that is no level is not used. Unnamed
#' colours are taken in the order given.
#'
#' @param colors A vector or a list of colours.
#' @param levels The levels, in legend order.
#' @param what What the colours belong to, for the error message, such as
#'   `"annotation 'grade'"` or ``"`class_colors`"``.
#' @param noun What the levels are called in the error message.
#' @return A character vector of colours.
#' @keywords internal
#' @noRd
bv_level_colors <- function(colors, levels, what, noun = "level(s)") {
  nms <- names(colors)
  colors <- as.character(unlist(colors, use.names = FALSE))
  if (is.null(nms)) {
    return(colors)
  }
  missing <- setdiff(levels, nms)
  if (length(missing) > 0L) {
    stop(sprintf(
      "%s has no colour for %s: %s.", what, noun,
      paste(utils::head(missing, 5), collapse = ", ")
    ), call. = FALSE)
  }
  colors[match(levels, nms)]
}

#' Distinct text values, most frequent first
#'
#' Equal counts keep code point order, as Python's
#' `sorted(counts, key=lambda c: (-counts[c], c))` has them.
#'
#' @param x A character vector.
#' @return The distinct values of `x`, NA left out.
#' @keywords internal
#' @noRd
bv_by_frequency <- function(x) {
  x <- x[!is.na(x)]
  levs <- bv_sort_text(x)
  n <- tabulate(match(x, levs), nbins = length(levs))
  levs[order(-n, method = "radix")]
}
