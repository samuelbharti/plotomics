#' Hi-C contact matrix
#'
#' `hic()` draws a Hi-C chromatin contact map on the GPU. The matrix is
#' normalized to an 8-bit texture and drawn as one WebGL quad (via `regl`), and
#' the fragment shader applies the colormap, so panning and zooming stay smooth
#' on very large matrices. A precomputed level-of-detail pyramid keeps
#' interaction fast when zoomed out. The axes (genomic coordinate ticks) and the
#' colorbar are drawn as vector overlays. No tile server is needed.
#'
#' @param mat A square numeric matrix of contact counts, a sparse matrix from
#'   the Matrix package (such as a `dgCMatrix`, `dgTMatrix` or `dsCMatrix`),
#'   or a data frame or list giving a sparse COO triplet with integer columns
#'   `i`, `j` and a numeric `v`. Triplet indices count bins from 0, so the
#'   first bin is 0. Indices that count from 1, as `Matrix::summary()` gives
#'   them, put every contact one bin off: subtract 1 from them, or pass the
#'   sparse matrix itself. A triplet whose smallest index is 1 gives a
#'   warning. When a triplet is supplied, `n` is needed, unless it can be
#'   inferred from `max(i, j) + 1`. A symmetric sparse matrix stores one
#'   triangle; with `symmetric = FALSE` the other triangle is filled in from
#'   it.
#' @param n Number of bins per axis for the sparse (i/j/v) form, where `NULL`
#'   takes `max(i, j) + 1`; ignored for a dense or a sparse matrix (taken from
#'   `nrow(mat)`).
#' @param bin_size Genomic bin size in base pairs, a positive number. It labels
#'   the axes in bp, kb or Mb. `NULL` (or `NA`) labels the axes by bin index.
#' @param start Genomic coordinate in base pairs where the first bin starts, a
#'   single number of 0 or more. The axes and the tooltip then read
#'   `start + bin * bin_size`. It needs `bin_size`. `NULL` starts at 0.
#' @param chrom Optional chromosome name shown as the axis title.
#' @param colormap Colormap for intensity: sequential `"viridis"` (the
#'   default) or `"ltc"` (an earthy teal to sand to rust ramp), or diverging
#'   `"rdbu"` or `"ltcdiv"` (its counterpart, neutral cream at the midpoint).
#'   A diverging colormap puts its middle colour on 0, or on 1 with the log
#'   transform, as for observed/expected ratios.
#' @param transform Intensity transform. `"log"` (default) colours the log10
#'   of each value, from the smallest positive value (or `vmin`) up, and the
#'   colour bar reads the values themselves; a value of 0 or less is
#'   background. `"linear"` colours the values as they are.
#' @param vmax Upper clip of the intensity scale: a finite number greater than
#'   `vmin`, and greater than 0 with the log transform. `NULL` (or `NA`) picks a
#'   high percentile automatically.
#' @param vmax_percentile Percentile in `(0, 1]` used to pick `vmax` when `vmax`
#'   is `NULL`. `NULL` (or `NA`) uses the component default.
#' @param vmin Lower clip of the intensity scale, a finite number. With the
#'   log transform, or when `vmin` is 0 or more, values at or below it are
#'   drawn as background. With the linear transform and a negative `vmin` (for
#'   example observed/expected log2 ratios), values below it take the lowest
#'   color. `NULL` (or `NA`) picks it: 0 on the linear scale, the smallest
#'   positive value on the log scale, and for a diverging colormap the mirror
#'   of `vmax` about the middle.
#' @param symmetric Mirror sparse `i`/`j`/`v` entries across the diagonal:
#'   `TRUE` or `FALSE`.
#' @param label Axis title (overrides `chrom` when set).
#' @param legend_title Title of the colour bar, a single string. `NULL` writes
#'   "contacts (log)" with the log transform and "contacts" otherwise.
#' @param theme Optional named list of theme overrides (colors, fonts, ...),
#'   merged over the component defaults in the browser. `NULL` uses the default
#'   theme.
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
#' @param legend_position Where the colour bar goes: `"right"`, the default,
#'   upright beside the map and as tall as it; `"top"` or `"bottom"`, flat in
#'   a band above the map or under its axis; or `"none"`.
#' @param title,subtitle,caption Optional text around the plot, each a
#'   single string. The title goes at the top left in semibold, and the
#'   subtitle under it in a muted colour, on up to two lines. The caption goes
#'   at the bottom left in a smaller muted font, such as for the source of the
#'   data. The plot takes the height they leave, and the PNG and SVG exports
#'   keep them. `NULL` or `NA`, the default, draws none.
#' @return An `htmlwidget` object.
#' @examples
#' set.seed(1)
#' n <- 200
#' # distance-decay background contact matrix
#' d <- abs(outer(seq_len(n), seq_len(n), `-`))
#' m <- 1000 / (d + 1)^1.2 + matrix(runif(n * n), n, n)
#' m <- (m + t(m)) / 2 # symmetrize
#' hic(m, bin_size = 10000, chrom = "chr1")
#' @export
hic <- function(mat,
                n = NULL,
                bin_size = NULL,
                start = NULL,
                chrom = NULL,
                colormap = c("viridis", "rdbu", "ltc", "ltcdiv"),
                transform = c("log", "linear"),
                vmax = NULL,
                vmax_percentile = NULL,
                vmin = NULL,
                symmetric = TRUE,
                label = NULL,
                legend_title = NULL,
                theme = NULL,
                width = NULL,
                height = NULL,
                element_id = NULL,
                legend_position = "right",
                title = NULL,
                subtitle = NULL,
                caption = NULL) {
  colormap <- match.arg(colormap)
  transform <- match.arg(transform)
  bin_size <- hic_number(
    bin_size, "bin_size", "a single positive number", function(v) v > 0
  )
  if (!is.null(start)) {
    if (!is.numeric(start) || length(start) != 1L || !is.finite(start) ||
      start < 0) {
      stop("`start` has to be a single number of 0 or more.", call. = FALSE)
    }
    if (is.null(bin_size)) {
      stop("`start` needs `bin_size`.", call. = FALSE)
    }
    start <- as.numeric(start)
  }
  if (!is.null(legend_title) &&
    (!is.character(legend_title) || length(legend_title) != 1L ||
      is.na(legend_title))) {
    stop("`legend_title` has to be a single string.", call. = FALSE)
  }
  vmin <- hic_number(vmin, "vmin")
  vmax <- hic_number(vmax, "vmax")
  vmax_percentile <- hic_number(
    vmax_percentile, "vmax_percentile", "in (0, 1]", function(v) v > 0 && v <= 1
  )
  # A vmax at or below the bottom of the scale leaves every cell background.
  if (!is.null(vmax)) {
    if (vmax <= (if (is.null(vmin)) 0 else vmin)) {
      stop("`vmax` must be greater than `vmin`.", call. = FALSE)
    }
    if (transform == "log" && vmax <= 0) {
      stop("`vmax` must be greater than 0 with the log transform.",
        call. = FALSE
      )
    }
  }
  if (!is.logical(symmetric) || length(symmetric) != 1L || is.na(symmetric)) {
    stop("`symmetric` must be a single true or false value.", call. = FALSE)
  }
  # A plain TRUE or FALSE: a name or a dim would reach the browser as an
  # object or an array, which reads as true.
  symmetric <- isTRUE(symmetric)

  columns <- list()
  if (inherits(mat, "sparseMatrix")) {
    trip <- hic_sparse_triplet(mat, mirror = !symmetric)
    n <- trip$n
    bv_require_nonempty(n, "mat")
    bv_require_nonempty(length(trip$i), "mat")
    bv_check_finite(trip$v, "mat")
    columns <- trip[c("i", "j", "v")]
  } else if (is.matrix(mat) || (is.array(mat) && length(dim(mat)) == 2)) {
    if (nrow(mat) != ncol(mat)) {
      stop("`mat` must be a square matrix.", call. = FALSE)
    }
    n <- nrow(mat)
    bv_require_nonempty(n, "mat")
    # Row-major (C order) flatten, the order the JS `values` column has.
    columns$values <- bv_require_numeric(as.vector(t(mat)), "mat")
    bv_check_finite(columns$values, "mat")
  } else if (is.data.frame(mat) || is.list(mat)) {
    i <- mat[["i"]]
    j <- mat[["j"]]
    v <- mat[["v"]]
    if (is.null(i) || is.null(j) || is.null(v)) {
      stop(
        "Sparse `mat` must provide `i`, `j` and `v` columns.",
        call. = FALSE
      )
    }
    i <- bv_require_numeric(i, "i")
    j <- bv_require_numeric(j, "j")
    v <- bv_require_numeric(v, "v")
    bv_require_len(list(i = i, j = j, v = v))
    # Guard the empty-triplet trap: `max(integer(0))` is -Inf; require rows
    # before inferring `n` from the indices.
    bv_require_nonempty(length(i), "i/j/v")
    # A contact with no row or no column index has no cell. Before this
    # check, `max()` and the range check below met the NA and stopped with
    # "missing value where TRUE/FALSE needed". Python stops with the same
    # message.
    for (name in c("i", "j")) {
      bad <- sum(!is.finite(if (name == "i") i else j))
      if (bad > 0L) {
        stop(sprintf(paste0(
          "`%s` has %d missing or infinite value(s); every contact needs ",
          "an `i` and a `j` index."
        ), name, bad), call. = FALSE)
      }
    }
    bv_check_finite(v, "v")
    i <- as.integer(i)
    j <- as.integer(j)
    if (min(i, j) == 1L) {
      warning(paste0(
        "The smallest `i`/`j` index is 1, but bins count from 0. Indices ",
        "that count from 1, such as those of `Matrix::summary()`, put every ",
        "contact one bin off: subtract 1 from `i` and `j`, or pass the ",
        "sparse matrix itself."
      ), call. = FALSE)
    }
    if (is.null(n)) {
      n <- max(i, j) + 1L
    }
    n <- as.integer(n)
    if (any(i < 0L) || any(i >= n) || any(j < 0L) || any(j >= n)) {
      stop(sprintf(
        "hi-c `i`/`j` indices must be in [0, n) = [0, %d).", n
      ), call. = FALSE)
    }
    columns$i <- i
    columns$j <- j
    columns$v <- as.numeric(v)
  } else {
    stop(
      "`mat` must be a square matrix or a list/data frame with i/j/v.",
      call. = FALSE
    )
  }

  meta <- list(n = as.integer(n))
  if (!is.null(bin_size)) meta$binSize <- bin_size
  if (!is.null(start)) meta$start <- start
  if (!is.null(chrom)) meta$chrom <- as.character(chrom)

  options <- list(
    colormap = colormap,
    transform = transform,
    symmetric = symmetric
  )
  if (!is.null(vmin)) options$vmin <- vmin
  # `vmax = NULL` means auto; only send it when the user fixed it.
  if (!is.null(vmax)) options$vmax <- vmax
  if (!is.null(vmax_percentile)) options$vmaxPercentile <- vmax_percentile
  if (!is.null(label)) options$label <- as.character(label)
  if (!is.null(legend_title)) options$legendTitle <- legend_title
  if (!is.null(theme)) options$theme <- theme
  options$legendPosition <- bv_legend_position(legend_position)

  options <- bv_titles(options, title, subtitle, caption)
  plotomics_widget(
    "hic", columns,
    meta = meta,
    options = options,
    width = width, height = height, element_id = element_id
  )
}

#' Shiny bindings for hic
#'
#' Output and render functions that put a [hic()] widget in a Shiny app or an
#' interactive R Markdown or Quarto document.
#'
#' @param output_id Output variable to read from.
#' @param width,height Element size, passed to
#'   [htmlwidgets::shinyWidgetOutput()].
#' @param expr An expression that generates a [hic()] widget.
#' @param env The environment in which to evaluate `expr`.
#' @param quoted Whether `expr` is already quoted. Defaults to `FALSE`.
#' @return `hicOutput()` returns a Shiny output UI element; `renderHic()`
#'   returns a Shiny render function.
#' @examples
#' if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
#'   ui <- shiny::fluidPage(hicOutput("h"))
#'   server <- function(input, output) {
#'     output$h <- renderHic({
#'       hic(matrix(runif(100), 10, 10))
#'     })
#'   }
#'   shiny::shinyApp(ui, server)
#' }
#' @name hic-shiny
#' @export
hicOutput <- function(output_id, width = "100%", height = "480px") {
  htmlwidgets::shinyWidgetOutput(output_id, "hic", width, height,
    package = "plotomics"
  )
}

#' @rdname hic-shiny
#' @export
renderHic <- function(expr, env = parent.frame(), quoted = FALSE) {
  if (!quoted) {
    expr <- substitute(expr)
  }
  htmlwidgets::shinyRenderWidget(expr, hicOutput, env, quoted = TRUE)
}

#' The i/j/v triplet of a sparse matrix from the Matrix package
#'
#' Reads the slots, which count from 0 as `hic()` does, so the package needs
#' no Matrix import. A matrix stored by column (such as a `dgCMatrix`), by
#' row or as triplets (such as a `dgTMatrix`) is read; a matrix with no
#' `x` slot, which holds only a pattern, gives each entry the value 1. A
#' symmetric matrix (such as a `dsCMatrix`) stores one triangle; with
#' `mirror` the other triangle is added.
#' @noRd
hic_sparse_triplet <- function(mat, mirror) {
  dims <- mat@Dim
  if (dims[1] != dims[2]) {
    stop("`mat` has to be a square matrix.", call. = FALSE)
  }
  has <- function(s) !is.null(attr(mat, s, exact = TRUE))
  if (has("i") && has("j")) {
    i <- mat@i
    j <- mat@j
  } else if (has("i") && has("p")) {
    i <- mat@i
    j <- rep.int(seq_len(dims[2]) - 1L, diff(mat@p))
  } else if (has("j") && has("p")) {
    i <- rep.int(seq_len(dims[1]) - 1L, diff(mat@p))
    j <- mat@j
  } else {
    stop(paste0(
      "`mat` has to be a sparse matrix stored by column, by row or as ",
      "triplets, such as a `dgCMatrix`."
    ), call. = FALSE)
  }
  v <- if (has("x")) as.numeric(mat@x) else rep(1, length(i))
  if (has("i") && has("j")) {
    # Triplets may repeat a cell; the Matrix package adds such entries up,
    # and so does the Python reader.
    key <- paste(i, j)
    if (anyDuplicated(key)) {
      v <- as.numeric(rowsum(v, key, reorder = FALSE))
      first <- !duplicated(key)
      i <- i[first]
      j <- j[first]
    }
  }
  if (mirror && inherits(mat, "symmetricMatrix")) {
    off <- i != j
    both <- c(i, j[off])
    j <- c(j, i[off])
    i <- both
    v <- c(v, v[off])
  }
  list(i = as.integer(i), j = as.integer(j), v = v, n = as.integer(dims[1]))
}

#' One number for a hic() argument, or NULL when it is NULL or NA
#'
#' NA leaves the argument unset, as NULL does. NaN, an infinite value, text,
#' a factor, more than one value, or a value `ok()` refuses stops with an
#' error that names the argument and what it has to be.
#' @noRd
hic_number <- function(x, name, what = "a single finite number", ok = NULL) {
  if (is.null(x) ||
    (is.atomic(x) && length(x) == 1L && is.na(x) && !is.nan(x))) {
    return(NULL)
  }
  if (!is.numeric(x) || length(x) != 1L || !is.finite(x) ||
    (!is.null(ok) && !ok(x))) {
    stop(sprintf("`%s` must be %s.", name, what), call. = FALSE)
  }
  # as.numeric() drops a name or a dim, so the browser gets a plain number.
  as.numeric(x)
}
