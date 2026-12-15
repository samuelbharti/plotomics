#' Shared input-validation helpers
#'
#' Internal helpers used by every component constructor, so all widgets check
#' their input the same way and word their errors as the Python package does.
#' They cover numeric coercion, finiteness, equal lengths and non-empty input,
#' and stop on bad input before a wrong payload reaches the browser.
#'
#' @keywords internal
#' @noRd
NULL

#' Require a numeric-like column, rejecting factors and characters.
#'
#' A bare `as.numeric()` silently turns a factor into its integer *codes* and a
#' character vector into `NA`s. This guard refuses both and returns a plain
#' double for anything else (integer, logical, double).
#'
#' @param x A vector read from user data.
#' @param name Column name used in the error message.
#' @return `as.numeric(x)`.
#' @keywords internal
#' @noRd
bv_require_numeric <- function(x, name) {
  if (is.factor(x) || is.character(x)) {
    got <- if (is.factor(x)) "a factor" else "text"
    stop(sprintf("`%s` has to be numeric; got %s.", name, got),
      call. = FALSE
    )
  }
  as.numeric(x)
}

#' Warn (once) about missing or infinite values in a numeric column.
#'
#' Counts the `NA`, `NaN`, `Inf` and `-Inf` entries and, if there are any,
#' gives one `warning()` naming the column and the count, in the words of the
#' Python package. It never stops: such values point to a problem in the data,
#' and the plot can still be drawn.
#'
#' @param x A numeric vector.
#' @param name Column name used in the warning message.
#' @return `x`, invisibly.
#' @keywords internal
#' @noRd
bv_check_finite <- function(x, name) {
  bad <- sum(!is.finite(x))
  if (bad > 0L) {
    warning(sprintf(paste0(
      "`%s` has %d value(s) that are missing (NA or NaN) or infinite ",
      "(Inf or -Inf)."
    ), name, bad), call. = FALSE)
  }
  invisible(x)
}

#' Require every named vector in a list to share one length.
#'
#' @param named_list A named list of vectors that all need the same length.
#' @return `named_list`, invisibly.
#' @keywords internal
#' @noRd
bv_require_len <- function(named_list) {
  lens <- vapply(named_list, length, integer(1))
  if (length(unique(lens)) > 1L) {
    parts <- paste0("`", names(named_list), "` (", lens, ")")
    stop(sprintf(
      "All columns have to be the same length; got %s.",
      paste(parts, collapse = ", ")
    ), call. = FALSE)
  }
  invisible(named_list)
}

#' Require a non-empty column/matrix input.
#'
#' @param n Row/cell count.
#' @param what Name of the input used in the error message.
#' @param unit What the input has to hold at least one of, such as `"row"`
#'   or `"row and one column"`.
#' @return `n`, invisibly.
#' @keywords internal
#' @noRd
bv_require_nonempty <- function(n, what, unit = "row") {
  if (n == 0L) {
    stop(sprintf("`%s` has to hold at least one %s.", what, unit),
      call. = FALSE
    )
  }
  invisible(n)
}

#' Require one TRUE or FALSE.
#'
#' Refuses `NA`, `NULL`, a number, a string and a vector longer than one,
#' with the message Python gives, and returns a plain `TRUE` or `FALSE`: a
#' name or a dim on the value would reach the browser as an object or an
#' array, which reads as true.
#'
#' @param x The value given.
#' @param name Argument name used in the error message.
#' @return `TRUE` or `FALSE`.
#' @keywords internal
#' @noRd
bv_require_flag <- function(x, name) {
  if (!is.logical(x) || length(x) != 1L || is.na(x)) {
    stop(sprintf("`%s` has to be a single true or false value.", name),
      call. = FALSE
    )
  }
  isTRUE(x)
}

#' Validate a precomputed clustermap leaf order / dendrogram.
#'
#' Accepts either a bare integer leaf order (a length-`n` permutation of
#' `0..n-1`) or a list with a valid `order` and an optional `merges` list (each
#' element carrying `left`, `right` and `height`). It checks what the JS
#' `normalizePrecomputed` expects, so a bad structure stops with an error in R
#' and is not silently dropped in the browser.
#'
#' @param x The supplied `row_linkage` / `col_linkage`.
#' @param n Number of leaves on that axis.
#' @param name Argument name used in error messages.
#' @return `x`, invisibly.
#' @keywords internal
#' @noRd
bv_check_linkage <- function(x, n, name) {
  is_valid_order <- function(o) {
    if (!is.numeric(o)) return(FALSE)
    if (length(o) != n || anyNA(o)) return(FALSE)
    if (any(o != floor(o))) return(FALSE)
    o <- as.integer(o)
    all(o >= 0L & o < n) && !anyDuplicated(o)
  }

  if (is.numeric(x)) {
    if (!is_valid_order(x)) {
      stop(sprintf(
        "`%s` leaf order has to be a length-%d permutation of 0..%d.",
        name, n, n - 1L
      ), call. = FALSE)
    }
    return(invisible(x))
  }

  if (is.list(x)) {
    if (is.null(x$order)) {
      stop(sprintf(
        "`%s` has to have an `order` entry (0-based leaf order).", name
      ), call. = FALSE)
    }
    if (!is_valid_order(x$order)) {
      stop(sprintf(
        "`%s` leaf order has to be a length-%d permutation of 0..%d.",
        name, n, n - 1L
      ), call. = FALSE)
    }
    if (!is.null(x$merges)) {
      ok <- is.list(x$merges) && all(vapply(x$merges, function(m) {
        is.list(m) && all(c("left", "right", "height") %in% names(m))
      }, logical(1)))
      if (!ok) {
        stop(sprintf(
          "Each entry of `%s$merges` has to have `left`, `right` and `height`.",
          name
        ), call. = FALSE)
      }
    }
    return(invisible(x))
  }

  stop(sprintf(
    "`%s` has to be an integer leaf order or a list with `order` and `merges`.",
    name
  ), call. = FALSE)
}

#' A title text: a single string, or NULL for none
#'
#' `NULL` and a single `NA` give `NULL`. A factor of one value gives its
#' text. Anything else is an error, the one Python raises too.
#'
#' @param x The argument as given.
#' @param name Argument name used in the error message.
#' @return A single string, or `NULL`.
#' @keywords internal
#' @noRd
bv_title_text <- function(x, name) {
  if (is.null(x)) return(NULL)
  if (is.factor(x)) x <- as.character(x)
  if (length(x) == 1L && is.atomic(x) && is.na(x)) return(NULL)
  if (!is.character(x) || length(x) != 1L) {
    stop(sprintf("`%s` has to be a single string, or NULL.", name),
      call. = FALSE
    )
  }
  x
}

#' Add the title, the subtitle and the caption to the options
#'
#' Checks each with `bv_title_text()` and sends the ones given as the
#' options of the same names, which every plot draws.
#'
#' @param options Named list of component options.
#' @param title,subtitle,caption The arguments of the plot function.
#' @return `options`, with the texts given.
#' @keywords internal
#' @noRd
bv_titles <- function(options, title = NULL, subtitle = NULL, caption = NULL) {
  texts <- list(title = title, subtitle = subtitle, caption = caption)
  for (k in c("title", "subtitle", "caption")) {
    text <- bv_title_text(texts[[k]], k)
    if (!is.null(text)) options[[k]] <- text
  }
  options
}

#' Check `legend_position`
#'
#' The places a matrix plot can put its legend. An unknown one would leave
#' the browser to guess, so it stops here with an error.
#'
#' @param x The value given for `legend_position`.
#' @return `x`, one of "right", "top", "bottom" or "none".
#' @noRd
bv_legend_position <- function(x) {
  if (!is.character(x) || length(x) != 1L || is.na(x) ||
    !(x %in% c("right", "top", "bottom", "none"))) {
    stop(
      "`legend_position` has to be one of \"right\", \"top\", \"bottom\" ",
      "or \"none\".",
      call. = FALSE
    )
  }
  x
}
