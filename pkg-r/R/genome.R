# Plots along the whole genome: copy_number(), copy_number_heatmap() and
# gistic() draw on the genome component, which lays the chromosomes end to
# end on one axis.

#' The chromosome lengths of the built-in assemblies
#'
#' Chromosomes 1 to 22, X and Y: the end of the last cytoband of each, from
#' the cytoband tables of maftools, as the JavaScript holds them.
#' @noRd
genome_assemblies <- list(
  hg19 = c(
    249250621, 243199373, 198022430, 191154276, 180915260, 171115067,
    159138663, 146364022, 141213431, 135534747, 135006516, 133851895,
    115169878, 107349540, 102531392, 90354753, 81195210, 78077248, 59128983,
    63025520, 48129895, 51304566, 155270560, 59373566
  ),
  hg38 = c(
    248956422, 242193529, 198295559, 190214555, 181538259, 170805979,
    159345973, 145138636, 138394717, 133797422, 135086622, 133275309,
    114364328, 107043718, 101991189, 90338345, 83257441, 80373285, 58617616,
    64444167, 46709983, 50818468, 156040895, 57227415
  )
)

#' The chromosome names of the built-in assemblies
#' @noRd
genome_human <- c(as.character(1:22), "X", "Y")

#' The key a chromosome name is looked up by: no "chr" prefix, upper case,
#' and M for MT
#' @noRd
genome_key <- function(x) {
  k <- toupper(sub("^chr", "", trimws(as.character(x)), ignore.case = TRUE))
  k[!is.na(k) & k == "MT"] <- "M"
  k
}

#' The chromosomes of the genome to draw, as `list(names, lengths)`
#' @noRd
genome_sizes <- function(assembly, chrom_sizes = NULL) {
  if (is.null(chrom_sizes)) {
    return(list(names = genome_human, lengths = genome_assemblies[[assembly]]))
  }
  if (is.data.frame(chrom_sizes) && ncol(chrom_sizes) >= 2L) {
    names <- as.character(chrom_sizes[[1]])
    lengths <- chrom_sizes[[2]]
  } else if (is.numeric(chrom_sizes) && !is.null(names(chrom_sizes))) {
    names <- names(chrom_sizes)
    lengths <- unname(chrom_sizes)
  } else {
    stop(
      "`chrom_sizes` has to be a named numeric vector of chromosome ",
      "lengths, or a data frame of names and lengths.",
      call. = FALSE
    )
  }
  lengths <- suppressWarnings(as.numeric(lengths))
  if (!length(names) || anyNA(names) || any(names == "") ||
    !all(is.finite(lengths) & lengths > 0)) {
    stop(
      "`chrom_sizes` has to give each chromosome a name and a length ",
      "above 0.",
      call. = FALSE
    )
  }
  list(names = names, lengths = lengths)
}

#' Warn about rows on chromosomes the genome lacks, and rows that end past
#' the end of their chromosome, as rows on another assembly do
#' @noRd
genome_check_rows <- function(chrom, end, sizes, what) {
  keys <- genome_key(sizes$names)
  # Each distinct name is looked up once: millions of rows hold a few dozen.
  names <- unique(chrom)
  key <- genome_key(names)
  # TCGA files number X and Y as 23 and 24.
  if ("X" %in% keys && !"23" %in% keys) key[!is.na(key) & key == "23"] <- "X"
  if ("Y" %in% keys && !"24" %in% keys) key[!is.na(key) & key == "24"] <- "Y"
  at <- match(key, keys)[match(chrom, names)]
  if (anyNA(at)) {
    missing <- unique(as.character(chrom[is.na(at)]))
    warning(sprintf(
      "%d %s on chromosomes the genome does not have (%s) are left out.",
      sum(is.na(at)), what,
      paste(utils::head(missing, 5), collapse = ", ")
    ), call. = FALSE)
  }
  past <- !is.na(at) & is.finite(end) & end > sizes$lengths[at]
  past[is.na(past)] <- FALSE
  if (any(past)) {
    warning(sprintf(paste0(
      "%d %s end past the end of their chromosome; check that `assembly` ",
      "is the genome of the data."
    ), sum(past), what), call. = FALSE)
  }
  invisible(NULL)
}

#' The column of `data` named by `given`, else the first whose name, in
#' lower case and without punctuation, is one of `candidates`
#' @noRd
genome_column <- function(data, given, candidates, arg, what, data_arg,
                          required = TRUE) {
  if (!is.null(given)) {
    if (!is.character(given) || length(given) != 1L ||
      !given %in% names(data)) {
      stop(sprintf(
        "`%s` has to name a column of `%s`.", arg, data_arg
      ), call. = FALSE)
    }
    return(given)
  }
  plain <- tolower(gsub("[^A-Za-z0-9]", "", names(data)))
  hit <- match(candidates, plain)
  hit <- hit[!is.na(hit)]
  if (length(hit)) {
    return(names(data)[hit[[1]]])
  }
  if (required) {
    stop(sprintf(
      "`%s` has no column of %s; name it with `%s`.", data_arg, what, arg
    ), call. = FALSE)
  }
  NULL
}

#' A single string, else an error
#' @noRd
genome_text <- function(x, name) {
  if (!is.character(x) || length(x) != 1L || is.na(x)) {
    stop(sprintf("`%s` has to be a single string.", name), call. = FALSE)
  }
  x
}

#' A single number above 0, else an error
#' @noRd
genome_positive <- function(x, name) {
  if (!is.numeric(x) || length(x) != 1L || !is.finite(x) || x <= 0) {
    stop(sprintf("`%s` has to be a single number above 0.", name),
      call. = FALSE
    )
  }
  as.numeric(x)
}

#' Whether each type of a GISTIC table is a deletion
#' @noRd
genome_is_del <- function(type) {
  out <- toupper(substr(trimws(as.character(type)), 1L, 3L)) == "DEL"
  out[is.na(out)] <- FALSE
  out
}

#' The options every genome plot shares
#' @noRd
genome_options <- function(options, assembly, chrom_sizes, chromosomes,
                           region, y_domain, x_label, y_label, zoom,
                           legend_position, legend_title, theme) {
  options$assembly <- assembly
  if (!is.null(chrom_sizes)) {
    sizes <- genome_sizes(assembly, chrom_sizes)
    options$chromSizes <- list(
      names = I(sizes$names), lengths = I(sizes$lengths)
    )
  }
  if (!is.null(chromosomes)) {
    if (!(is.character(chromosomes) || is.numeric(chromosomes)) ||
      !length(chromosomes) || anyNA(chromosomes)) {
      stop("`chromosomes` has to be a vector of chromosome names.",
        call. = FALSE
      )
    }
    options$chromosomes <- as.character(chromosomes)
  }
  if (!is.null(region)) options$region <- genome_text(region, "region")
  if (!is.null(y_domain)) options$yDomain <- track_range(y_domain, "y_domain")
  if (!is.null(x_label)) options$xLabel <- genome_text(x_label, "x_label")
  if (!is.null(y_label)) options$yLabel <- genome_text(y_label, "y_label")
  options$zoom <- bv_require_flag(zoom, "zoom")
  options$legendPosition <- legend_position
  if (!is.null(legend_title)) {
    options$legendTitle <- genome_text(legend_title, "legend_title")
  }
  if (!is.null(theme)) options$theme <- theme
  options
}

#' The columns of a table of copy number segments: those named, else
#' those found by the names of CBS output and TCGA and GDC segment files
#' @noRd
genome_segment_columns <- function(segments, sample, chrom, start, end,
                                   value, sample_candidates = TRUE) {
  list(
    chrom = genome_column(segments, chrom,
      c("chrom", "chromosome", "chr", "seqnames", "seqname"),
      "chrom", "chromosomes", "segments"
    ),
    start = genome_column(segments, start,
      c("start", "locstart", "startbp", "startposition", "chromstart"),
      "start", "start positions", "segments"
    ),
    end = genome_column(segments, end,
      c("end", "locend", "endbp", "endposition", "chromend"),
      "end", "end positions", "segments"
    ),
    value = genome_column(segments, value,
      c(
        "segmean", "segmentmean", "segcn", "log2ratio", "log2", "mean",
        "value"
      ),
      "value", "segment means", "segments"
    ),
    sample = if (sample_candidates) {
      genome_column(segments, sample,
        c(
          "sample", "id", "sampleid", "samplename", "tumorsamplebarcode",
          "barcode"
        ),
        "sample", "samples", "segments",
        required = FALSE
      )
    }
  )
}

#' Copy number segments along the genome
#'
#' `copy_number()` draws the segments of a copy number caller, such as CBS,
#' along the whole genome: each segment is a horizontal line over its
#' stretch of the chromosome, at its mean log2 ratio, coloured on a
#' diverging scale from losses through 0 to gains, with a colour bar. The
#' segments of several samples draw over each other, and hovering one fades
#' the others.
#'
#' The chromosomes lie end to end in bands of two shades, with their names
#' under the axis where they fit. The wheel zooms and a drag pans; zoomed
#' in, the axis gives positions in Mb. A double-click on a chromosome zooms
#' to it, and a second one, or the reset button, shows the whole genome
#' again. Zooming in stops at 10 kb: base-level views are for [igv()].
#'
#' The tooltip gives the sample, the locus and the value of the segment
#' under the pointer. The segments are drawn on a canvas, once per pixel
#' where they pile up, so 500,000 segments draw in well under a second.
#'
#' @param segments A data frame with a row per segment: its chromosome, its
#'   start and end in base pairs and its value, and optionally its sample. The
#'   column names of CBS output and of TCGA and GDC segment files are
#'   recognised, such as `Chromosome`, `Start`, `End`, `Segment_Mean` and
#'   `Sample`, or `chrom`, `loc.start`, `loc.end`, `seg.mean` and `ID`. A
#'   chromosome may be named `"7"` or `"chr7"`, and 23 and 24 stand for X and Y.
#'   A row with a missing position or value is left out.
#' @param sample,chrom,start,end,value The names of the columns of
#'   `segments` that hold the sample, the chromosome, the start, the end and
#'   the value of each segment. `NULL` (the default) finds them by name.
#' @param assembly The genome of the positions: `"hg38"` (the default) or
#'   `"hg19"`. A segment that ends past the end of its chromosome gives a
#'   warning, as data on another assembly does.
#' @param chrom_sizes The chromosomes of another genome, such as the mouse:
#'   a named numeric vector of their lengths in base pairs, or a data frame
#'   of names and lengths, in the order to draw them. It takes the place of
#'   `assembly`. `NULL` (the default) uses `assembly`.
#' @param chromosomes The chromosomes to draw, in order, such as `1:22` for
#'   the autosomes. `NULL` (the default) draws every chromosome of the
#'   genome, and X and Y only when a segment is on them.
#' @param region The part of the genome to show first: a chromosome, such
#'   as `"chr7"`, or a locus, such as `"chr7:50,000,000-60,000,000"`. `NULL`
#'   (the default) shows the whole genome.
#' @param color_by `"value"` (the default) colours the segments by their
#'   value, with a colour bar; `"sample"` gives each sample a colour of
#'   `theme$categorical`, with a legend.
#' @param gain_color,loss_color The colours of gains (values above 0) and
#'   losses (below 0).
#' @param neutral_color The colour of 0 on the diverging scale. `NULL` (the
#'   default) takes a grey that shows on the theme background.
#' @param color_limit The value that takes the full gain colour, and its
#'   negative the full loss colour. `NULL` (the default) takes the 98th
#'   percentile of the absolute values, rounded up.
#' @param y_domain The range of values shown, as `c(low, high)`. `NULL`
#'   (the default) fits it to the data, with 0 in it.
#' @param x_label,y_label Axis titles, each a single string. `y_label` also
#'   names the value in the tooltip and titles the colour bar.
#' @param segment_width The thickness of a segment in px.
#' @param zoom Zoom with the wheel and pan by drag: `TRUE` (the default) or
#'   `FALSE`.
#' @param legend_position Where the colour bar or the legend goes: `"top"`
#'   (the default), `"right"`, `"bottom"` or `"none"`.
#' @param legend_title Optional legend title, a single string. `NULL` titles
#'   the colour bar with `y_label`.
#' @inheritParams hic
#' @return An `htmlwidget` object.
#' @seealso [gistic()] for the regions of a GISTIC run.
#' @examples
#' # The segments of TCGA-AB-2878 from the TCGA LAML cohort with a mean
#' # log2 ratio past 0.2 either way: gains of 1p and 8p, losses of 5q and
#' # 16q. From LAML_CBS_segments.tsv.gz in maftools, on hg19.
#' seg <- data.frame(
#'   Sample = "TCGA-AB-2878",
#'   Chromosome = c(1, 1, 1, 3, 5, 7, 7, 8, 10, 15, 16, 16, 16, 16, 16, 16),
#'   Start = c(
#'     3218610, 79960085, 80111564, 12296469, 89908905, 50688132, 87576216,
#'     28805908, 4365399, 101708340, 46507665, 60271831, 79288709, 79300988,
#'     82856013, 82864309
#'   ),
#'   End = c(
#'     79950786, 80106902, 100698328, 12897776, 157726274, 50694457,
#'     92288320, 42933372, 4387033, 101715448, 53988978, 79288687, 79300657,
#'     82855053, 82864247, 89379936
#'   ),
#'   Seg.CN = c(
#'     0.887, -0.888, 0.918, -0.987, -0.936, -0.620, -0.772, 0.840, -1.016,
#'     -1.055, 0.705, -0.725, -0.972, -0.725, -0.934, -0.725
#'   )
#' )
#' copy_number(seg,
#'   assembly = "hg19", y_label = "segment mean",
#'   title = "Copy number changes of TCGA-AB-2878",
#'   subtitle = "TCGA LAML, 16 CBS segments past 0.2 either way, hg19"
#' )
#'
#' \donttest{
#' # Every segment of one patient, read from the maftools repository.
#' url <- paste0(
#'   "https://raw.githubusercontent.com/PoisonAlien/maftools/master/",
#'   "inst/extdata/TCGA.AB.3009.hg19.seg.txt"
#' )
#' seg <- tryCatch(read.delim(url), error = function(e) NULL)
#' if (!is.null(seg)) {
#'   copy_number(seg,
#'     assembly = "hg19",
#'     title = "Copy number of TCGA-AB-3009",
#'     subtitle = "TCGA LAML, 818 CBS segments of one patient on hg19"
#'   )
#' }
#' }
#' @export
copy_number <- function(segments,
                        sample = NULL,
                        chrom = NULL,
                        start = NULL,
                        end = NULL,
                        value = NULL,
                        assembly = c("hg38", "hg19"),
                        chrom_sizes = NULL,
                        chromosomes = NULL,
                        region = NULL,
                        color_by = c("value", "sample"),
                        gain_color = "#B2182B",
                        loss_color = "#2166AC",
                        neutral_color = NULL,
                        color_limit = NULL,
                        y_domain = NULL,
                        x_label = "chromosome",
                        y_label = "log2 copy number ratio",
                        segment_width = 3,
                        zoom = TRUE,
                        legend_position = c("top", "right", "bottom", "none"),
                        legend_title = NULL,
                        theme = NULL,
                        width = NULL,
                        height = NULL,
                        element_id = NULL,
                        title = NULL,
                        subtitle = NULL,
                        caption = NULL) {
  assembly <- match.arg(assembly)
  color_by <- match.arg(color_by)
  legend_position <- match.arg(legend_position)
  if (!is.data.frame(segments)) {
    stop("`segments` has to be a data frame.", call. = FALSE)
  }
  bv_require_nonempty(nrow(segments), "segments")
  cols <- genome_segment_columns(segments, sample, chrom, start, end, value)
  chroms <- as.character(segments[[cols$chrom]])
  starts <- bv_require_numeric(segments[[cols$start]], cols$start)
  ends <- bv_require_numeric(segments[[cols$end]], cols$end)
  values <- bv_require_numeric(segments[[cols$value]], cols$value)
  bv_check_finite(values, cols$value)
  sizes <- genome_sizes(assembly, chrom_sizes)
  genome_check_rows(chroms, ends, sizes, "segment(s)")

  columns <- list(chrom = chroms, start = starts, end = ends, value = values)
  meta <- list()
  if (!is.null(cols$sample)) {
    samples <- segments[[cols$sample]]
    columns$label <- as.character(samples)
    # Hovering a sample fades the others, once there are several.
    if (length(unique(samples)) > 1L || color_by == "sample") {
      columns$group <- as.character(samples)
      meta$groups <- if (is.factor(samples)) {
        levels(samples)
      } else {
        unique(as.character(samples[!is.na(samples)]))
      }
    }
  } else if (color_by == "sample") {
    stop("`color_by = \"sample\"` needs a sample column.", call. = FALSE)
  }

  options <- list(
    kind = "segments",
    colorBy = if (color_by == "sample") "group" else "value",
    gainColor = bv_colour(genome_text(gain_color, "gain_color")),
    lossColor = bv_colour(genome_text(loss_color, "loss_color")),
    segmentWidth = genome_positive(segment_width, "segment_width")
  )
  if (!is.null(neutral_color)) {
    options$neutralColor <- bv_colour(
      genome_text(neutral_color, "neutral_color")
    )
  }
  if (!is.null(color_limit)) {
    options$colorLimit <- genome_positive(color_limit, "color_limit")
  }
  options <- genome_options(
    options, assembly, chrom_sizes, chromosomes, region, y_domain,
    x_label, y_label, zoom, legend_position, legend_title, theme
  )
  options <- bv_titles(options, title, subtitle, caption)
  plotomics_widget(
    "genome", columns,
    meta = meta,
    options = options,
    width = width, height = height, element_id = element_id,
    array_meta = "groups",
    array_options = c("chromosomes", "yDomain")
  )
}

#' Copy number of a cohort as a heatmap
#'
#' `copy_number_heatmap()` draws the copy number segments of many samples
#' as a heatmap: one row per sample, with the genome across, and each
#' segment filled in its row on a diverging scale from losses through 0 to
#' gains, with a colour bar. The chromosomes are named above the rows, in a
#' strip of two shades, and the sample names are left of the rows when each
#' row is tall enough for one.
#'
#' The wheel zooms and a drag pans, as in [copy_number()]; a double-click
#' on a chromosome zooms to it. The tooltip gives the sample, the locus and
#' the value of the segment under the pointer. The rows are drawn as an
#' image of one pixel per row and column: where the rows are thinner than a
#' pixel, or the segments narrower, a pixel takes the value farthest from 0
#' of those on it, so a focal change stays in sight. 2,000 samples draw in
#' well under a second.
#'
#' @param segments A data frame with a row per segment: its sample, its
#'   chromosome, its start and end in base pairs and its value. The column names
#'   of CBS output and of TCGA and GDC segment files are recognised, as for
#'   [copy_number()].
#' @param samples The samples to draw, in order from the top. `NULL` (the
#'   default) draws every sample, in the order of the levels of the sample
#'   column when it is a factor, else in the order of their first rows.
#' @param neutral_color The colour of 0 on the diverging scale. `NULL` (the
#'   default) takes a near white.
#' @param x_label,y_label Axis titles, each a single string: `x_label` over
#'   the chromosome names, `y_label` left of the rows. `NULL` draws no
#'   `x_label`, and a `y_label` that counts the samples, such as
#'   `"191 samples"`.
#' @param legend_title The title of the colour bar, which also names the
#'   value in the tooltip.
#' @param legend_position Where the colour bar goes: `"top"` (the default),
#'   `"right"`, `"bottom"` or `"none"`.
#' @inheritParams copy_number
#' @return An `htmlwidget` object.
#' @seealso [copy_number()] for the segments of one sample along the
#'   genome, and [karyotype()] for the segments of one sample beside its
#'   chromosomes.
#' @examples
#' # The segments longer than 5 Mb with a mean past 0.5 either way of three
#' # patients of the TCGA LAML cohort, from LAML_CBS_segments.tsv.gz in
#' # maftools, on hg19.
#' seg <- data.frame(
#'   Sample = rep(c("TCGA-AB-2878", "TCGA-AB-2904", "TCGA-AB-2938"), c(7, 8, 8)),
#'   Chromosome = c(
#'     1, 1, 5, 8, 16, 16, 16, 1, 5, 7, 11, 11, 18, 18, 20, 1, 5, 7, 7, 17,
#'     19, 21, 21
#'   ),
#'   Start = c(
#'     3218610, 80111564, 89908905, 28805908, 46507665, 60271831, 82864309,
#'     3218610, 105881818, 37881714, 456120, 34285077, 12290429, 64118886,
#'     21201474, 224433022, 110926110, 106617751, 144105941, 987221,
#'     11739580, 18998537, 40187750
#'   ),
#'   End = c(
#'     79950786, 100698328, 157726274, 42933372, 53988978, 79288687,
#'     89379936, 78644493, 180360469, 54707160, 22343121, 44818981,
#'     26434227, 77109240, 31386157, 240534692, 162221666, 129810467,
#'     158385118, 7253001, 19946091, 26525691, 47678295
#'   ),
#'   Seg.CN = c(
#'     0.887, 0.918, -0.936, 0.840, 0.705, -0.725, -0.725, 0.766, -0.833,
#'     -0.835, -0.873, -0.857, -0.861, -0.880, 0.802, 0.678, -0.645, -0.609,
#'     -0.649, -0.646, 1.087, 0.536, 2.520
#'   )
#' )
#' copy_number_heatmap(seg,
#'   assembly = "hg19", legend_title = "segment mean",
#'   title = "Large copy number changes of three AML patients",
#'   subtitle = "TCGA LAML, CBS segments over 5 Mb past 0.5 either way, hg19"
#' )
#'
#' \donttest{
#' # Every segment of the 191 patients, read from the maftools repository.
#' url <- paste0(
#'   "https://raw.githubusercontent.com/PoisonAlien/maftools/master/",
#'   "inst/extdata/LAML_CBS_segments.tsv.gz"
#' )
#' path <- tempfile(fileext = ".tsv.gz")
#' ok <- tryCatch(
#'   {
#'     utils::download.file(url, path, mode = "wb", quiet = TRUE)
#'     TRUE
#'   },
#'   error = function(e) FALSE
#' )
#' if (ok) {
#'   seg <- utils::read.delim(gzfile(path))
#'   copy_number_heatmap(seg,
#'     assembly = "hg19", legend_title = "segment mean",
#'     title = "Copy number of an AML cohort",
#'     subtitle = "TCGA LAML, 6,470 CBS segments of 191 patients on hg19"
#'   )
#' }
#' unlink(path)
#' }
#' @export
copy_number_heatmap <- function(segments,
                                sample = NULL,
                                chrom = NULL,
                                start = NULL,
                                end = NULL,
                                value = NULL,
                                samples = NULL,
                                assembly = c("hg38", "hg19"),
                                chrom_sizes = NULL,
                                chromosomes = NULL,
                                region = NULL,
                                gain_color = "#B2182B",
                                loss_color = "#2166AC",
                                neutral_color = NULL,
                                color_limit = NULL,
                                x_label = NULL,
                                y_label = NULL,
                                zoom = TRUE,
                                legend_position = c(
                                  "top", "right", "bottom", "none"
                                ),
                                legend_title = "log2 copy number ratio",
                                theme = NULL,
                                width = NULL,
                                height = NULL,
                                element_id = NULL,
                                title = NULL,
                                subtitle = NULL,
                                caption = NULL) {
  assembly <- match.arg(assembly)
  legend_position <- match.arg(legend_position)
  if (!is.data.frame(segments)) {
    stop("`segments` has to be a data frame.", call. = FALSE)
  }
  bv_require_nonempty(nrow(segments), "segments")
  cols <- genome_segment_columns(segments, sample, chrom, start, end, value)
  if (is.null(cols$sample)) {
    stop(
      "`segments` has no column of samples; name it with `sample`.",
      call. = FALSE
    )
  }
  raw <- segments[[cols$sample]]
  names <- as.character(raw)
  order <- if (is.factor(raw)) {
    levels(raw)
  } else {
    unique(names[!is.na(names)])
  }
  rows <- seq_len(nrow(segments))
  if (!is.null(samples)) {
    if (!(is.character(samples) || is.numeric(samples)) ||
      !length(samples) || anyNA(samples)) {
      stop("`samples` has to be a vector of sample names.", call. = FALSE)
    }
    samples <- unique(as.character(samples))
    unknown <- setdiff(samples, names)
    if (length(unknown)) {
      stop(sprintf(
        "`segments` has no sample %s.",
        paste0("\"", utils::head(unknown, 3), "\"", collapse = ", ")
      ), call. = FALSE)
    }
    order <- samples
    rows <- which(names %in% samples)
  }
  chroms <- as.character(segments[[cols$chrom]])[rows]
  starts <- bv_require_numeric(segments[[cols$start]], cols$start)[rows]
  ends <- bv_require_numeric(segments[[cols$end]], cols$end)[rows]
  values <- bv_require_numeric(segments[[cols$value]], cols$value)[rows]
  bv_check_finite(values, cols$value)
  sizes <- genome_sizes(assembly, chrom_sizes)
  genome_check_rows(chroms, ends, sizes, "segment(s)")
  if (is.null(y_label)) {
    y_label <- sprintf(
      "%s sample%s", format(length(order), big.mark = ","),
      if (length(order) == 1L) "" else "s"
    )
  }

  columns <- list(
    chrom = chroms, start = starts, end = ends, value = values,
    label = names[rows], group = names[rows]
  )
  options <- list(
    kind = "matrix",
    gainColor = bv_colour(genome_text(gain_color, "gain_color")),
    lossColor = bv_colour(genome_text(loss_color, "loss_color"))
  )
  if (!is.null(neutral_color)) {
    options$neutralColor <- bv_colour(
      genome_text(neutral_color, "neutral_color")
    )
  }
  if (!is.null(color_limit)) {
    options$colorLimit <- genome_positive(color_limit, "color_limit")
  }
  options <- genome_options(
    options, assembly, chrom_sizes, chromosomes, region, NULL,
    x_label, y_label, zoom, legend_position, legend_title, theme
  )
  options <- bv_titles(options, title, subtitle, caption)
  plotomics_widget(
    "genome", columns,
    meta = list(groups = order),
    options = options,
    width = width, height = height, element_id = element_id,
    array_meta = "groups",
    array_options = "chromosomes"
  )
}

#' GISTIC scores along the genome
#'
#' `gistic()` draws the regions of a GISTIC 2.0 run along the whole genome:
#' the G-score of each amplified region as a bar above the axis and of each
#' deleted region below it. Regions with a q-value under `q_cutoff` are in
#' full colour and the others faded, and a dashed line on each side marks
#' the lowest G-score that reaches the cutoff. With `peaks`, each peak has a
#' label on its highest bar, clear of the bars and of the other labels; a
#' label with no free place is left out.
#'
#' The genome axis zooms and pans as in [copy_number()]. The tooltip names
#' the region under the pointer an amplification or a deletion and gives
#' its locus, its G-score as the file gives it, positive for both, and its
#' q-value.
#'
#' @param scores The regions of the run: the `scores.gistic` file GISTIC
#'   writes, as its path or URL, or as a data frame read from it, with the
#'   columns
#'   `Type` (`"Amp"` or `"Del"`), `Chromosome`, `Start`, `End`,
#'   `-log10(q-value)` and `G-score`. Names that differ only in case and
#'   punctuation, as `read.delim()` gives them, are found too.
#' @param peaks Optional peaks to label: a data frame as [gistic_peaks()]
#'   returns, with columns `type`, `chrom`, `start`, `end` and `label`, one
#'   row per peak. A peak's label goes on the highest region of its type
#'   between `start` and `end`.
#' @param q_cutoff The q-value under which a region counts as significant.
#' @param amp_color,del_color The colours of amplifications and deletions.
#' @param x_label,y_label Axis titles, each a single string. `y_label`
#'   titles the G-scores and names them in the tooltip.
#' @inheritParams copy_number
#' @return An `htmlwidget` object.
#' @seealso [gistic_peaks()] to read the peaks and their genes.
#' @examples
#' # The highest region of each of the 16 GISTIC peaks of the TCGA LAML
#' # cohort, from scores.gistic in maftools, on hg19, labelled with the
#' # cytoband of its peak.
#' scores <- data.frame(
#'   Type = rep(c("Amp", "Del"), c(4, 12)),
#'   Chromosome = c(1, 11, 20, 21, 3, 5, 7, 7, 9, 12, 12, 16, 17, 17, 18, 20),
#'   Start = c(
#'     47517960, 118345896, 29846281, 39703136, 73042699, 138609609,
#'     50635730, 131244686, 84308948, 12429651, 91351306, 78015442, 3603913,
#'     29597493, 12533241, 49048253
#'   ),
#'   End = c(
#'     47525221, 118349414, 30861529, 40182177, 73125156, 138619622,
#'     50999772, 132437663, 85853953, 12512738, 91442315, 78129057, 3714058,
#'     29624903, 12535276, 49206144
#'   ),
#'   `-log10(q-value)` = c(
#'     1.600, 7.941, 0.731, 6.150, 1.698, 6.887, 3.106, 4.467, 0.617,
#'     2.623, 1.011, 2.987, 0.903, 3.490, 1.680, 0.831
#'   ),
#'   `G-score` = c(
#'     0.0697, 0.1892, 0.0513, 0.1525, 0.0448, 0.1100, 0.0618, 0.0748,
#'     0.0306, 0.0561, 0.0363, 0.0607, 0.0346, 0.0658, 0.0442, 0.0329
#'   ),
#'   check.names = FALSE
#' )
#' peaks <- data.frame(
#'   type = scores$Type, chrom = scores$Chromosome,
#'   start = scores$Start, end = scores$End,
#'   label = c(
#'     "1p33", "11q23.3 KMT2A", "20q11.21", "21q22.2", "3p13", "5q31.2",
#'     "7p12.1", "7q32.3", "9q21.32", "12p13.2", "12q21.33", "16q23.1",
#'     "17p13.2", "17q11.2", "18p11.21", "20q13.13"
#'   )
#' )
#' gistic(scores, peaks,
#'   assembly = "hg19",
#'   title = "GISTIC peaks of copy number change in AML",
#'   subtitle = "TCGA LAML, the highest region of each of 16 peaks, hg19"
#' )
#'
#' \donttest{
#' # Every region and peak of the run, read from the maftools repository.
#' maftools <- paste0(
#'   "https://raw.githubusercontent.com/PoisonAlien/maftools/master/",
#'   "inst/extdata/"
#' )
#' run <- tryCatch(
#'   list(
#'     scores = read.delim(paste0(maftools, "scores.gistic"),
#'       check.names = FALSE
#'     ),
#'     peaks = gistic_peaks(
#'       paste0(maftools, "all_lesions.conf_99.txt"),
#'       amp_genes = paste0(maftools, "amp_genes.conf_99.txt"),
#'       del_genes = paste0(maftools, "del_genes.conf_99.txt")
#'     )
#'   ),
#'   error = function(e) NULL
#' )
#' if (!is.null(run)) {
#'   gistic(run$scores, run$peaks,
#'     assembly = "hg19",
#'     title = "GISTIC peaks of copy number change in AML",
#'     subtitle = "TCGA LAML, G-scores of 5,972 regions on hg19"
#'   )
#' }
#' }
#' @export
gistic <- function(scores,
                   peaks = NULL,
                   q_cutoff = 0.25,
                   assembly = c("hg38", "hg19"),
                   chrom_sizes = NULL,
                   chromosomes = NULL,
                   region = NULL,
                   amp_color = "#B2182B",
                   del_color = "#2166AC",
                   y_domain = NULL,
                   x_label = "chromosome",
                   y_label = "G-score",
                   zoom = TRUE,
                   legend_position = c("top", "right", "bottom", "none"),
                   legend_title = NULL,
                   theme = NULL,
                   width = NULL,
                   height = NULL,
                   element_id = NULL,
                   title = NULL,
                   subtitle = NULL,
                   caption = NULL) {
  assembly <- match.arg(assembly)
  legend_position <- match.arg(legend_position)
  if (is.character(scores) && length(scores) == 1L) {
    scores <- utils::read.delim(scores, check.names = FALSE)
  }
  if (!is.data.frame(scores)) {
    stop(
      "`scores` has to be a data frame or the path of a scores.gistic file.",
      call. = FALSE
    )
  }
  bv_require_nonempty(nrow(scores), "scores")
  col <- function(candidates, what) {
    name <- genome_column(scores, NULL, candidates, "scores", what, "scores",
      required = FALSE
    )
    if (is.null(name)) {
      stop(sprintf(
        "`scores` has no column of %s, as scores.gistic has.", what
      ), call. = FALSE)
    }
    scores[[name]]
  }
  type <- col("type", "types (Amp or Del)")
  chroms <- as.character(col(c("chromosome", "chrom", "chr"), "chromosomes"))
  starts <- bv_require_numeric(col("start", "starts"), "Start")
  ends <- bv_require_numeric(col("end", "ends"), "End")
  g <- bv_require_numeric(col("gscore", "G-scores"), "G-score")
  nlq <- bv_require_numeric(
    col(c("log10qvalue", "xlog10qvalue", "log10q"), "-log10 q-values"),
    "-log10(q-value)"
  )
  if (!is.numeric(q_cutoff) || length(q_cutoff) != 1L ||
    !is.finite(q_cutoff) || q_cutoff <= 0 || q_cutoff > 1) {
    stop("`q_cutoff` has to be a single number above 0 and at most 1.",
      call. = FALSE
    )
  }
  is_del <- genome_is_del(type)
  values <- ifelse(is_del, -abs(g), abs(g))
  strong <- is.finite(nlq) & nlq > -log10(q_cutoff)
  sizes <- genome_sizes(assembly, chrom_sizes)
  genome_check_rows(chroms, ends, sizes, "region(s)")

  # The lowest G-score that reaches the cutoff, on each side.
  q_text <- format(q_cutoff)
  ref <- list()
  if (any(strong & !is_del)) {
    ref[[length(ref) + 1L]] <- list(
      y = min(values[strong & !is_del]), label = paste("q =", q_text)
    )
  }
  if (any(strong & is_del)) {
    ref[[length(ref) + 1L]] <- list(
      y = max(values[strong & is_del]), label = paste("q =", q_text)
    )
  }
  # The tooltip names the direction and gives the G-score as the file
  # has it, with the q-value of the region.
  q <- 10^(-nlq)
  columns <- list(
    chrom = chroms, start = starts, end = ends, value = values,
    highlight = as.integer(strong),
    label = ifelse(is_del, "deletion", "amplification"),
    tipValue = abs(g),
    detail = ifelse(is.finite(q),
      paste("q-value:", formatC(q, digits = 3, format = "g")), ""
    )
  )
  meta <- list()
  if (!is.null(peaks)) {
    meta <- gistic_labels(peaks, chroms, starts, ends, values, is_del)
  }
  options <- list(
    kind = "bars",
    colorBy = "sign",
    gainColor = bv_colour(genome_text(amp_color, "amp_color")),
    lossColor = bv_colour(genome_text(del_color, "del_color")),
    gainLabel = "amplification",
    lossLabel = "deletion",
    fadedLabel = paste("q \u2265", q_text),
    refLines = ref
  )
  options <- genome_options(
    options, assembly, chrom_sizes, chromosomes, region, y_domain,
    x_label, y_label, zoom, legend_position, legend_title, theme
  )
  options <- bv_titles(options, title, subtitle, caption)
  plotomics_widget(
    "genome", columns,
    meta = meta,
    options = options,
    width = width, height = height, element_id = element_id,
    array_meta = c("labelChrom", "labelPos", "labelText", "labelValue"),
    array_options = c("chromosomes", "yDomain", "refLines")
  )
}

#' The labels of the peaks, each on the highest region of its type inside
#' it
#' @noRd
gistic_labels <- function(peaks, chroms, starts, ends, values, is_del) {
  if (!is.data.frame(peaks)) {
    stop("`peaks` has to be a data frame.", call. = FALSE)
  }
  need <- c("type", "chrom", "start", "end")
  if (!all(need %in% names(peaks))) {
    stop(
      "`peaks` has to have the columns type, chrom, start and end, ",
      "as gistic_peaks() returns.",
      call. = FALSE
    )
  }
  text <- if ("label" %in% names(peaks)) {
    as.character(peaks$label)
  } else if ("cytoband" %in% names(peaks)) {
    as.character(peaks$cytoband)
  } else {
    stop("`peaks` has to have a label or a cytoband column.", call. = FALSE)
  }
  key <- genome_key(chroms)
  peak_key <- genome_key(peaks$chrom)
  peak_del <- genome_is_del(peaks$type)
  out <- list(
    labelChrom = character(), labelPos = numeric(), labelText = character(),
    labelValue = numeric()
  )
  for (k in seq_len(nrow(peaks))) {
    if (is.na(text[[k]]) || text[[k]] == "") next
    inside <- which(
      key == peak_key[[k]] & is_del == peak_del[[k]] &
        ends >= peaks$start[[k]] & starts <= peaks$end[[k]] &
        is.finite(values)
    )
    if (!length(inside)) next
    best <- inside[which.max(abs(values[inside]))]
    out$labelChrom <- c(out$labelChrom, chroms[[best]])
    out$labelPos <- c(out$labelPos, (starts[[best]] + ends[[best]]) / 2)
    out$labelText <- c(out$labelText, text[[k]])
    out$labelValue <- c(out$labelValue, values[[best]])
  }
  out
}

#' Read the peaks of a GISTIC run
#'
#' `gistic_peaks()` reads the peaks of a GISTIC 2.0 run from the
#' `all_lesions.conf_XX.txt` file it writes, and the genes of each peak
#' from its `amp_genes.conf_XX.txt` and `del_genes.conf_XX.txt` files, for
#' the labels of [gistic()].
#'
#' A peak's label is its cytoband, followed by its genes when the wide peak
#' holds `label_genes` named genes or fewer, such as `"11q23.3 KMT2A"`.
#' Genes GISTIC lists with an Ensembl id, such as small RNAs written
#' `"SNORA51|ENSG00000207147.1"`, do not count as named.
#'
#' @param lesions The path or URL of an `all_lesions.conf_XX.txt` file, or
#'   a data frame read from it with `check.names = FALSE`.
#' @param amp_genes,del_genes Optional paths or URLs of the
#'   `amp_genes.conf_XX.txt` and `del_genes.conf_XX.txt` files of the same
#'   run. `NULL` labels each peak with its cytoband alone.
#' @param label_genes The most named genes a peak can hold and still name
#'   them in its label. 0 names none.
#' @return A data frame with one row per peak: `type` (`"Amp"` or `"Del"`),
#'   `cytoband`, `chrom`, `start` and `end` (the wide peak limits),
#'   `q_value`, `genes` (the genes of the wide peak, separated by commas)
#'   and `label`.
#' @seealso [gistic()] to draw the scores with these labels.
#' @examples
#' # Three peaks of the TCGA LAML run in maftools, as all_lesions.conf_99.txt
#' # and amp_genes.conf_99.txt give them, written to files.
#' lesions <- tempfile()
#' writeLines(c(
#'   paste("Unique Name", "Descriptor", "Wide Peak Limits", "q values",
#'     sep = "\t"
#'   ),
#'   paste("Amplification Peak 1", "1p33    ",
#'     "chr1:47516423-47533836(probes 23153:23159)", "0.025106",
#'     sep = "\t"
#'   ),
#'   paste("Amplification Peak 2", "11q23.3 ",
#'     "chr11:118341650-118354357(probes 1039906:1039930)", "1.145e-08",
#'     sep = "\t"
#'   ),
#'   paste("Amplification Peak 4", "21q22.2 ",
#'     "chr21:39509205-42282190(probes 1469472:1471687)", "7.0827e-07",
#'     sep = "\t"
#'   )
#' ), lesions)
#' genes <- tempfile()
#' writeLines(c(
#'   "cytoband\t11q23.3\t21q22.2\t1p33\t",
#'   "q value\t1.145e-08\t7.0827e-07\t0.025106\t",
#'   "residual q value\t1.145e-08\t7.0827e-07\t0.025106\t",
#'   paste0(
#'     "wide peak boundaries\tchr11:118341650-118354357\t",
#'     "chr21:39509205-42282190\tchr1:47516423-47533836\t"
#'   ),
#'   "genes in wide peak\tKMT2A\tSNORA51|ENSG00000207147.1\tCYP4Z1\t",
#'   "\t\tERG\tCYP4X1\t",
#'   "\t\tETS2\t\t",
#'   "\t\tPSMG1\t\t"
#' ), genes)
#' gistic_peaks(lesions, amp_genes = genes)
#' unlink(c(lesions, genes))
#' @export
gistic_peaks <- function(lesions, amp_genes = NULL, del_genes = NULL,
                         label_genes = 2) {
  if (is.character(lesions) && length(lesions) == 1L) {
    lesions <- utils::read.delim(lesions,
      check.names = FALSE, colClasses = "character"
    )
  }
  if (!is.data.frame(lesions)) {
    stop(
      "`lesions` has to be a data frame or the path of an all_lesions file.",
      call. = FALSE
    )
  }
  need <- c("Unique Name", "Descriptor", "Wide Peak Limits", "q values")
  if (!all(need %in% names(lesions))) {
    stop(
      "`lesions` has to have the columns of an all_lesions file: ",
      paste(need, collapse = ", "), ".",
      call. = FALSE
    )
  }
  if (!is.numeric(label_genes) || length(label_genes) != 1L ||
    !is.finite(label_genes) || label_genes < 0) {
    stop("`label_genes` has to be a single number of 0 or more.",
      call. = FALSE
    )
  }
  name <- as.character(lesions[["Unique Name"]])
  keep <- !grepl("CN values", name, fixed = TRUE)
  lesions <- lesions[keep, , drop = FALSE]
  name <- name[keep]
  type <- ifelse(startsWith(trimws(name), "Amp"), "Amp", "Del")
  limits <- trimws(sub("\\(.*$", "", as.character(lesions[["Wide Peak Limits"]])))
  parts <- regmatches(limits, regexec("^(chr)?([^:]+):(\\d+)-(\\d+)$", limits))
  if (!all(lengths(parts) == 5L)) {
    stop("A wide peak limit of `lesions` does not read as chr:start-end.",
      call. = FALSE
    )
  }
  chrom <- vapply(parts, function(p) p[[3]], character(1))
  start <- vapply(parts, function(p) as.numeric(p[[4]]), numeric(1))
  end <- vapply(parts, function(p) as.numeric(p[[5]]), numeric(1))
  band <- trimws(as.character(lesions[["Descriptor"]]))
  genes_of <- c(gistic_genes(amp_genes, "Amp"), gistic_genes(del_genes, "Del"))
  genes <- lapply(seq_along(name), function(k) {
    key <- paste(type[[k]], limits[[k]])
    if (key %in% names(genes_of)) genes_of[[key]] else character()
  })
  label <- vapply(seq_along(name), function(k) {
    named <- genes[[k]][!grepl("|", genes[[k]], fixed = TRUE)]
    if (length(named) && length(named) <= label_genes) {
      paste(band[[k]], paste(named, collapse = ", "))
    } else {
      band[[k]]
    }
  }, character(1))
  data.frame(
    type = type,
    cytoband = band,
    chrom = chrom,
    start = start,
    end = end,
    q_value = suppressWarnings(as.numeric(lesions[["q values"]])),
    genes = vapply(genes, paste, character(1), collapse = ","),
    label = label,
    stringsAsFactors = FALSE
  )
}

#' The genes of each wide peak of an amp_genes or del_genes file, by
#' "<type> <wide peak limits>"
#' @noRd
gistic_genes <- function(path, type) {
  if (is.null(path)) {
    return(list())
  }
  if (!is.character(path) || length(path) != 1L) {
    stop(sprintf(
      "`%s_genes` has to be the path of a %s_genes file.",
      tolower(type), tolower(type)
    ), call. = FALSE)
  }
  rows <- strsplit(readLines(path, warn = FALSE), "\t", fixed = TRUE)
  first <- vapply(rows, function(r) {
    if (length(r)) trimws(r[[1]]) else ""
  }, character(1))
  at <- match("wide peak boundaries", first)
  if (is.na(at)) {
    stop(sprintf(
      "The %s_genes file has no row of wide peak boundaries.", tolower(type)
    ), call. = FALSE)
  }
  bounds <- trimws(rows[[at]][-1])
  out <- list()
  for (j in seq_along(bounds)) {
    if (bounds[[j]] == "") next
    g <- vapply(rows[-seq_len(at)], function(r) {
      if (length(r) > j) trimws(r[[j + 1L]]) else ""
    }, character(1))
    out[[paste(type, bounds[[j]])]] <- g[g != ""]
  }
  out
}

#' Shiny bindings for the genome plots
#'
#' Output and render functions that put a [copy_number()],
#' [copy_number_heatmap()], [gistic()], [manhattan()] or [rainfall()]
#' widget in a Shiny app or an interactive R Markdown or Quarto document.
#'
#' @param output_id Output variable to read from.
#' @param width,height Element size, passed to
#'   [htmlwidgets::shinyWidgetOutput()].
#' @param expr An expression that generates a [copy_number()],
#'   [copy_number_heatmap()], [gistic()], [manhattan()] or [rainfall()]
#'   widget.
#' @param env The environment in which to evaluate `expr`.
#' @param quoted Whether `expr` is already quoted. Defaults to `FALSE`.
#' @return `genomeOutput()` returns a Shiny output UI element;
#'   `renderGenome()` returns a Shiny render function.
#' @examples
#' if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
#'   ui <- shiny::fluidPage(genomeOutput("cn"))
#'   server <- function(input, output) {
#'     output$cn <- renderGenome({
#'       # The 5q and 7q losses of TCGA-AB-2878 (TCGA LAML, hg19).
#'       copy_number(data.frame(
#'         chrom = c(5, 7), start = c(89908905, 87576216),
#'         end = c(157726274, 92288320), value = c(-0.936, -0.772)
#'       ), assembly = "hg19")
#'     })
#'   }
#'   shiny::shinyApp(ui, server)
#' }
#' @name genome-shiny
#' @export
genomeOutput <- function(output_id, width = "100%", height = "420px") {
  htmlwidgets::shinyWidgetOutput(output_id, "genome", width, height,
    package = "plotomics"
  )
}

#' @rdname genome-shiny
#' @export
renderGenome <- function(expr, env = parent.frame(), quoted = FALSE) {
  if (!quoted) {
    expr <- substitute(expr)
  }
  htmlwidgets::shinyRenderWidget(expr, genomeOutput, env, quoted = TRUE)
}
