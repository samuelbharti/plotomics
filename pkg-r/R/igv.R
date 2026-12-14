#' Genome viewer (igv.js)
#'
#' An embeddable interactive genome browser powered by
#' [igv.js](https://github.com/igvteam/igv.js). Unlike the other plotomics
#' components this one is *config-driven*: igv.js streams and tiles remote
#' indexed files (BAM/CRAM, bigWig, VCF, BED, ...) itself, so data flows
#' through the browser configuration as URLs, not as columns. Building the
#' widget fetches nothing; igv.js loads the genome and the tracks in the
#' browser when the widget is shown.
#'
#' Supply either a full igv.js `config` (a named list matching the igv.js
#' browser configuration) or the convenience arguments `genome`, `locus` and
#' `tracks`, which are assembled into a config when `config` is `NULL`.
#'
#' A track colour that names an R colour CSS lacks, such as `"grey20"`, is
#' sent as its hex value. That holds for the `color` entry of each track and
#' every entry whose name ends in `Color` or `Colors`, such as `altColor` or
#' `nucleotideColors`, in `tracks` and in `config$tracks`.
#'
#' igv.js draws its own tracks, so the widget takes no plotomics `theme`. It
#' shows the look of the default theme: track names without boxes in the
#' muted text colour and font, the ruler, the ideogram and the data axes in
#' quiet greys, features that have no colour of their own in the first theme
#' colour, and the theme background. A reference with no cytoband file shows
#' no ideogram, unless `config` sets `showIdeogram`. The SVG and PNG exports
#' show the same look. With no genome, the widget shows "No genome loaded".
#' It keeps the default padding of 10 px around the browser.
#'
#' @param genome Genome identifier understood by igv.js (e.g. `"hg38"`,
#'   `"hg19"`, `"mm10"`). Used when `config` is `NULL`. `NULL` sends no
#'   genome, so igv.js starts with no reference loaded; pass a `config` with
#'   a `reference` for an assembly igv.js does not know. Tracks need a
#'   genome, so `NULL` with `tracks` and no `config` stops with an error.
#' @param locus Optional initial locus, e.g.
#'   `"chr8:127,736,588-127,739,371"`, or a gene symbol. Used when `config`
#'   is `NULL`.
#' @param tracks A list of igv.js track configurations, each a named list
#'   with at least a `url`. Used when `config` is `NULL`. Wrap a single track
#'   in [list()] too. In Shiny, tracks are additive: on a re-render, a track
#'   already shown is not loaded again, a changed track loads as a new one,
#'   and a track left out stays shown.
#' @param config Optional full igv.js browser configuration (named list).
#'   When supplied it is passed through as it is, and `genome`, `locus` and
#'   `tracks` are not sent.
#' @param width,height Widget dimensions (any valid CSS size).
#' @param element_id Optional explicit DOM id.
#' @param title,subtitle,caption Optional text around the plot, each a
#'   single string. The title goes at the top left in semibold, and the
#'   subtitle under it in a muted colour, on up to two lines. The caption goes
#'   at the bottom left in a smaller muted font, such as for the source of the
#'   data. The plot takes the height they leave, and the PNG and SVG exports
#'   keep them. `NULL` or `NA`, the default, draws none.
#' @return An `htmlwidget` object.
#' @examples
#' # The hg38 genome at the MYC locus
#' igv(genome = "hg38", locus = "chr8:127,736,588-127,739,371")
#'
#' \donttest{
#' # The CTCF ChIP-seq signal of GM12878 cells from ENCODE on top, read by
#' # the browser from the ENCODE bucket on Amazon S3
#' igv(
#'   genome = "hg38",
#'   locus = "chr8:127,690,000-127,790,000",
#'   tracks = list(list(
#'     name = "CTCF, GM12878 (ENCODE ENCFF734CUT)",
#'     url = paste0(
#'       "https://encode-public.s3.amazonaws.com/2020/10/01/",
#'       "a42c46dc-c33f-4906-8469-ba93e2cf30d3/ENCFF734CUT.bigWig"
#'     ),
#'     format = "bigWig",
#'     color = "steelblue4"
#'   ))
#' )
#' }
#' @export
igv <- function(genome = "hg38",
                locus = NULL,
                tracks = NULL,
                config = NULL,
                width = NULL,
                height = NULL,
                element_id = NULL,
                title = NULL,
                subtitle = NULL,
                caption = NULL) {
  if (!is.null(config) && !igv_is_config(config)) {
    stop("`config` needs to be a named list (an igv.js browser config).",
      call. = FALSE
    )
  }
  if (!is.null(tracks) && !igv_is_track_list(tracks)) {
    stop("`tracks` needs to be a list of igv.js track configurations.",
      call. = FALSE
    )
  }
  if (!is.null(genome) && !igv_is_string(genome)) {
    stop("`genome` needs to be one string, or NULL for no genome.",
      call. = FALSE
    )
  }
  if (!is.null(locus) && !igv_is_string(locus)) {
    stop("`locus` needs to be one string.", call. = FALSE)
  }
  # igv.js places tracks on a genome; with none it never finishes loading.
  if (is.null(config) && is.null(genome) && length(tracks) > 0L) {
    stop(paste0(
      "`genome` has to be given with `tracks`, such as \"hg38\". For an ",
      "assembly igv.js does not know, pass a `config` with a `reference`."
    ), call. = FALSE)
  }

  if (!is.null(config)) {
    # Each track that is a named list takes the conversion, even when
    # another entry of the list is not one.
    if (is.list(config[["tracks"]]) && is.null(names(config[["tracks"]]))) {
      config$tracks <- igv_track_colours(config$tracks)
    }
    options <- list(config = config)
  } else {
    # `genome = NULL` stays in the list and crosses as null, so the
    # browser's "hg38" default does not take its place.
    options <- list(genome = unname(genome))
    if (!is.null(locus)) options$locus <- unname(locus)
    if (length(tracks) > 0L) options$tracks <- igv_track_colours(tracks)
  }

  # igv streams via config URLs, so there are no data columns.
  options <- bv_titles(options, title, subtitle, caption)
  plotomics_widget(
    "igv", columns = list(),
    options = options,
    width = width, height = height, element_id = element_id
  )
}

#' Shiny bindings for igv
#'
#' Output and render functions for using [igv()] within Shiny applications
#' and interactive R Markdown / Quarto documents.
#'
#' @param output_id Output variable to read from.
#' @param width,height Element size, passed to
#'   [htmlwidgets::shinyWidgetOutput()].
#' @param expr An expression that generates an [igv()] widget.
#' @param env The environment in which to evaluate `expr`.
#' @param quoted Is `expr` already quoted? Defaults to `FALSE`.
#' @return `igvOutput()` returns a Shiny output UI element; `renderIgv()`
#'   returns a Shiny render function.
#' @examples
#' if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
#'   ui <- shiny::fluidPage(igvOutput("genome"))
#'   server <- function(input, output) {
#'     output$genome <- renderIgv({
#'       igv(genome = "hg38", locus = "MYC")
#'     })
#'   }
#'   shiny::shinyApp(ui, server)
#' }
#' @name igv-shiny
#' @export
igvOutput <- function(output_id, width = "100%", height = "480px") {
  htmlwidgets::shinyWidgetOutput(output_id, "igv", width, height,
    package = "plotomics"
  )
}

#' @rdname igv-shiny
#' @export
renderIgv <- function(expr, env = parent.frame(), quoted = FALSE) {
  if (!quoted) {
    expr <- substitute(expr)
  }
  htmlwidgets::shinyRenderWidget(expr, igvOutput, env, quoted = TRUE)
}

#' Whether `x` is one string that is not NA
#' @noRd
igv_is_string <- function(x) {
  is.character(x) && length(x) == 1L && !is.na(x)
}

#' Whether `x` is a named list, or an empty one
#'
#' A data frame is a named list too, but not a config.
#' @noRd
igv_is_config <- function(x) {
  if (!is.list(x) || is.data.frame(x)) {
    return(FALSE)
  }
  length(x) == 0L || (!is.null(names(x)) && all(nzchar(names(x))))
}

#' Whether `x` is an unnamed list of track configurations
#'
#' A single track given without the list() around it is a named list, and
#' would reach the browser as an object, not as a list of tracks.
#' @noRd
igv_is_track_list <- function(x) {
  is.list(x) && !is.data.frame(x) && is.null(names(x)) &&
    all(vapply(x, function(t) length(t) > 0L && igv_is_config(t), logical(1)))
}

#' Track colours as the browser reads them
#'
#' Applies `bv_colour()` to the `color` entry of each track and to every
#' entry whose name ends in `Color` or `Colors`, such as `altColor` or
#' `nucleotideColors`. An entry that is not a named list is kept as given.
#' @noRd
igv_track_colours <- function(tracks) {
  lapply(tracks, function(track) {
    if (length(track) == 0L || !igv_is_config(track)) {
      return(track)
    }
    for (k in grep("^color$|Colors?$", names(track), value = TRUE)) {
      if (!is.null(track[[k]])) track[[k]] <- bv_colour(track[[k]])
    }
    track
  })
}
