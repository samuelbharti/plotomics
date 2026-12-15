# karyotype(): the chromosomes of a genome as ideograms, with variants and
# copy number segments on them.

#' The cytobands of another genome as the band columns of `meta`
#' @noRd
karyotype_bands <- function(cytobands) {
  if (!is.data.frame(cytobands)) {
    stop("`cytobands` has to be a data frame.", call. = FALSE)
  }
  find <- function(candidates, what, required = TRUE) {
    genome_column(cytobands, NULL, candidates, "cytobands", what,
      "cytobands",
      required = required
    )
  }
  cols <- list(
    chrom = find(c("chrom", "chromosome", "chr", "seqnames"), "chromosomes"),
    start = find(c("chromstart", "start", "startbp"), "band starts"),
    end = find(c("chromend", "end", "endbp"), "band ends"),
    name = find(c("name", "band", "bandname"), "band names", FALSE),
    stain = find(c("giestain", "stain", "gie"), "Giemsa stains", FALSE)
  )
  starts <- bv_require_numeric(cytobands[[cols$start]], cols$start)
  ends <- bv_require_numeric(cytobands[[cols$end]], cols$end)
  chroms <- as.character(cytobands[[cols$chrom]])
  keep <- !is.na(chroms) & is.finite(starts) & is.finite(ends) & ends > starts
  if (!any(keep)) {
    stop("`cytobands` has no band with a start before its end.", call. = FALSE)
  }
  text <- function(col) {
    if (is.null(col)) rep("", sum(keep)) else as.character(cytobands[[col]])[keep]
  }
  bands <- list(
    bandChrom = chroms[keep], bandStart = starts[keep], bandEnd = ends[keep],
    bandName = text(cols$name), bandStain = text(cols$stain)
  )
  # The chromosome lengths, for the checks of the rows.
  len <- tapply(bands$bandEnd, factor(bands$bandChrom,
    levels = unique(bands$bandChrom)
  ), max)
  list(meta = bands, sizes = list(names = names(len), lengths = unname(len)))
}

#' Ideograms of the chromosomes, with variants and copy number on them
#'
#' `karyotype()` draws the chromosomes of a genome as ideograms, with their
#' Giemsa bands and centromeres, and marks on them: a tick at each variant,
#' coloured by its class, a block over each copy number segment, coloured
#' from losses through 0 to gains, and, with `density = TRUE`, a strip of
#' the number of variants in each megabase.
#'
#' `layout = "side"` stands the chromosomes upright side by side, the short
#' arm at the top, in as many rows as their names need; `layout =
#' "stacked"` lays them flat one under the other. Each chromosome is drawn
#' to scale, with an axis in Mb. The segments run on one side of each
#' ideogram, and the ticks and the strip on the other.
#'
#' The bands of hg19 and hg38 are built in, from the cytoband tables of the
#' R package maftools; another genome comes in through `cytobands`. The
#' tooltip names the band, the variant, the segment or the stretch of the
#' strip under the pointer. The ticks of one pixel in one colour draw once,
#' so 100,000 variants draw in a fraction of a second.
#'
#' @param variants A data frame with a row per variant, such as a MAF file or a
#'   table of chromosomes and positions; `NULL` (the default) for none. The
#'   columns of a MAF are recognised: `Chromosome`, `Start_Position`,
#'   `Variant_Classification` for the class, `Hugo_Symbol` and `HGVSp_Short` or
#'   `Protein_Change` for the tooltip, and `Tumor_Sample_Barcode` for the
#'   sample. A chromosome may be named `"7"` or `"chr7"`, and 23 and 24 stand
#'   for X and Y.
#' @param segments A data frame of copy number segments, as for
#'   [copy_number()]: chromosome, start, end and value, and optionally the
#'   sample; `NULL` (the default) for none.
#' @param sample The one sample to draw, when `variants` or `segments`
#'   holds several. `NULL` (the default) draws every variant, and needs the
#'   segments of one sample.
#' @param chrom,pos The names of the columns of `variants` that hold the
#'   chromosome and the position of each variant. `NULL` (the default)
#'   finds them by name.
#' @param group The name of the column of `variants` whose values colour
#'   the ticks, with a legend. `NULL` (the default) takes the variant class
#'   of a MAF, written with spaces, such as "Missense Mutation"; `FALSE`
#'   draws every tick in `tick_color`.
#' @param label The name of the column of `variants` that names each
#'   variant in the tooltip. `NULL` (the default) takes the gene and the
#'   protein change of a MAF.
#' @param sample_column The name of the column of `variants` and
#'   `segments` that holds the sample. `NULL` (the default) finds it by
#'   name.
#' @param assembly The genome of the positions: `"hg38"` (the default) or
#'   `"hg19"`, whose bands are built in.
#' @param cytobands The bands of another genome: a data frame with a row
#'   per band and its chromosome, start, end, name and Giemsa stain, as the
#'   UCSC `cytoBand.txt` files hold them. It takes the place of `assembly`.
#' @param chromosomes The chromosomes to draw, in order, such as `1:22` for
#'   the autosomes. `NULL` (the default) draws every chromosome.
#' @param layout `"side"` (the default) or `"stacked"`; see above.
#' @param density Draw the strip of the number of variants: `TRUE` or
#'   `FALSE` (the default).
#' @param density_bin The stretch each step of the strip counts, in base
#'   pairs: 1 Mb by default.
#' @param density_color The colour of the most variants on the strip.
#' @param tick_color The colour of the ticks without a group. `NULL` (the
#'   default) takes the foreground colour of the theme.
#' @param group_colors The colours of the groups, in the order of their
#'   levels or of their first rows. `NULL` (the default) gives the variant
#'   classes of a MAF the colours [oncoplot()] gives them.
#' @param gain_color,loss_color The colours of gains (segment values above
#'   0) and losses (below 0).
#' @param neutral_color The colour of 0. `NULL` (the default) takes a grey
#'   that shows on the background.
#' @param color_limit The segment value that takes the full gain colour,
#'   and its negative the full loss colour. `NULL` (the default) takes the
#'   98th percentile of the absolute values, rounded up.
#' @param value_label What the segment values are, for the colour bar and
#'   the tooltip.
#' @param legend_position Where the legends go: `"top"` (the default),
#'   `"right"`, `"bottom"` or `"none"`.
#' @param legend_title The title of the legend of the groups. `NULL` (the
#'   default) takes `"variant class"` for the classes of a MAF, else none.
#' @inheritParams hic
#' @return An `htmlwidget` object.
#' @seealso [copy_number()] and [rainfall()] for the same data along one
#'   genome axis.
#' @examples
#' # Ten of the 42 somatic variants of TCGA-AB-3009, from tcga_laml.maf.gz
#' # in maftools (TCGA LAML, hg19), and its two segments longer than 5 Mb
#' # with a mean past 0.3 either way, from TCGA.AB.3009.hg19.seg.txt: the
#' # loss of Y.
#' maf <- data.frame(
#'   Hugo_Symbol = c(
#'     "RUNX1", "WT1", "DNM2", "PHF6", "SUZ12", "DAXX", "GNAI2", "EED",
#'     "CTCF", "NF1"
#'   ),
#'   Chromosome = c(21, 11, 19, 23, 17, 6, 3, 11, 16, 17),
#'   Start_Position = c(
#'     36252869, 32417909, 10909237, 133551224, 30293198, 33288297,
#'     50293695, 85968591, 67660469, 29562981
#'   ),
#'   Variant_Classification = rep(
#'     c("Frame_Shift_Ins", "Missense_Mutation", "Nonsense_Mutation"),
#'     c(3, 5, 2)
#'   ),
#'   Protein_Change = c(
#'     "p.G138fs", "p.-169fs", "p.T471fs", "p.G287V", "p.G163D", "p.R371W",
#'     "p.R179H", "p.L196Q", "p.R457*", "p.R1306*"
#'   )
#' )
#' seg <- data.frame(
#'   Chromosome = "Y", Start = c(2650438, 9387994),
#'   End = c(9164332, 59018259), Segment_Mean = c(-0.4398, -0.3877)
#' )
#' karyotype(maf, seg,
#'   assembly = "hg19",
#'   title = "Variants and copy number of TCGA-AB-3009",
#'   subtitle = "TCGA LAML on hg19: ten somatic variants and the loss of Y"
#' )
#'
#' \donttest{
#' # Every variant of the cohort, with the number per Mb, read from the
#' # maftools repository.
#' url <- paste0(
#'   "https://raw.githubusercontent.com/PoisonAlien/maftools/master/",
#'   "inst/extdata/tcga_laml.maf.gz"
#' )
#' path <- tempfile(fileext = ".maf.gz")
#' ok <- tryCatch(
#'   {
#'     utils::download.file(url, path, mode = "wb", quiet = TRUE)
#'     TRUE
#'   },
#'   error = function(e) FALSE
#' )
#' if (ok) {
#'   maf <- utils::read.delim(gzfile(path), comment.char = "#")
#'   karyotype(maf,
#'     assembly = "hg19", layout = "stacked", density = TRUE,
#'     title = "Somatic variants of an AML cohort",
#'     subtitle = "TCGA LAML on hg19, 2,207 variants of 193 patients"
#'   )
#' }
#' unlink(path)
#' }
#' @export
karyotype <- function(variants = NULL,
                      segments = NULL,
                      sample = NULL,
                      chrom = NULL,
                      pos = NULL,
                      group = NULL,
                      label = NULL,
                      sample_column = NULL,
                      assembly = c("hg38", "hg19"),
                      cytobands = NULL,
                      chromosomes = NULL,
                      layout = c("side", "stacked"),
                      density = FALSE,
                      density_bin = 1e6,
                      density_color = "#252525",
                      tick_color = NULL,
                      group_colors = NULL,
                      gain_color = "#B2182B",
                      loss_color = "#2166AC",
                      neutral_color = NULL,
                      color_limit = NULL,
                      value_label = "log2 copy number ratio",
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
  layout <- match.arg(layout)
  legend_position <- match.arg(legend_position)
  if (!is.null(sample)) sample <- genome_text(sample, "sample")
  meta <- list()
  sizes <- genome_sizes(assembly)
  if (!is.null(cytobands)) {
    bands <- karyotype_bands(cytobands)
    meta <- bands$meta
    sizes <- bands$sizes
  }
  pick_sample <- function(data, data_arg, need_one) {
    col <- genome_column(data, sample_column,
      c("tumorsamplebarcode", "sample", "sampleid", "samplename", "id", "barcode"),
      "sample_column", "samples", data_arg,
      required = FALSE
    )
    rows <- seq_len(nrow(data))
    if (is.null(col)) {
      if (!is.null(sample)) {
        stop(sprintf(
          "`sample` needs a sample column in `%s`.", data_arg
        ), call. = FALSE)
      }
      return(rows)
    }
    ids <- as.character(data[[col]])
    distinct <- unique(ids[!is.na(ids)])
    if (is.null(sample)) {
      if (need_one && length(distinct) > 1L) {
        stop(sprintf(
          "`%s` holds %d samples; pick one with `sample`, such as \"%s\".",
          data_arg, length(distinct), distinct[[1]]
        ), call. = FALSE)
      }
      return(rows)
    }
    if (!sample %in% distinct) {
      stop(sprintf(
        "`%s` has no sample \"%s\" in its column %s.", data_arg, sample, col
      ), call. = FALSE)
    }
    which(!is.na(ids) & ids == sample)
  }

  columns <- list()
  is_class <- FALSE
  if (!is.null(variants)) {
    if (!is.data.frame(variants)) {
      stop("`variants` has to be a data frame.", call. = FALSE)
    }
    bv_require_nonempty(nrow(variants), "variants")
    find <- function(given, candidates, arg, what, required = TRUE) {
      genome_column(variants, given, candidates, arg, what, "variants",
        required = required
      )
    }
    chrom_col <- find(chrom, gwas_columns$chrom, "chrom", "chromosomes")
    pos_col <- find(pos,
      c("startposition", "pos", "position", "start", "startbp", "chromstart"),
      "pos", "positions"
    )
    group_col <- if (isFALSE(group)) {
      NULL
    } else {
      find(group, "variantclassification", "group", "variant classes",
        required = FALSE
      )
    }
    is_class <- is.null(group) && !is.null(group_col)
    rows <- pick_sample(variants, "variants", need_one = FALSE)
    chroms <- as.character(variants[[chrom_col]])[rows]
    starts <- bv_require_numeric(variants[[pos_col]], pos_col)[rows]
    keep <- !is.na(chroms) & is.finite(starts)
    rows <- rows[keep]
    chroms <- chroms[keep]
    starts <- starts[keep]
    genome_check_rows(chroms, starts, sizes, "variant(s)")
    columns <- list(chrom = chroms, start = starts)
    labels <- if (!is.null(label)) {
      as.character(variants[[find(label, character(), "label", "labels")]])
    } else {
      gene <- find(NULL, c("hugosymbol", "gene", "symbol"), "label", "genes",
        required = FALSE
      )
      change <- find(NULL, c("hgvspshort", "proteinchange", "aachange"),
        "label", "protein changes",
        required = FALSE
      )
      if (is.null(gene)) {
        NULL
      } else {
        g <- as.character(variants[[gene]])
        if (!is.null(change)) {
          ch <- as.character(variants[[change]])
          ok <- !is.na(ch) & ch != "" & ch != "NA" & ch != "."
          g[ok] <- paste(g[ok], ch[ok])
        }
        g
      }
    }
    if (!is.null(labels)) columns$label <- labels[rows]
    if (!is.null(group_col)) {
      raw <- variants[[group_col]]
      values <- as.character(raw)
      levels <- if (is.factor(raw)) levels(raw) else unique(values[rows][!is.na(values[rows])])
      if (is_class) {
        values <- gsub("_", " ", values, fixed = TRUE)
        levels <- gsub("_", " ", levels, fixed = TRUE)
      }
      columns$group <- values[rows]
      meta$groups <- levels
      if (!is.null(group_colors)) {
        if (!is.character(group_colors) || anyNA(group_colors) ||
          length(group_colors) < length(levels)) {
          stop(sprintf(
            "`group_colors` has to give a colour to each of the %d groups.",
            length(levels)
          ), call. = FALSE)
        }
        meta$groupColors <- bv_colour(unname(group_colors))
      }
    }
  }
  if (!is.null(segments)) {
    if (!is.data.frame(segments)) {
      stop("`segments` has to be a data frame.", call. = FALSE)
    }
    bv_require_nonempty(nrow(segments), "segments")
    cols <- genome_segment_columns(segments, sample_column, NULL, NULL, NULL,
      NULL,
      sample_candidates = FALSE
    )
    rows <- pick_sample(segments, "segments", need_one = TRUE)
    seg_chrom <- as.character(segments[[cols$chrom]])[rows]
    seg_end <- bv_require_numeric(segments[[cols$end]], cols$end)[rows]
    genome_check_rows(seg_chrom, seg_end, sizes, "segment(s)")
    seg_value <- bv_require_numeric(segments[[cols$value]], cols$value)[rows]
    bv_check_finite(seg_value, cols$value)
    meta$segChrom <- seg_chrom
    meta$segStart <- bv_require_numeric(segments[[cols$start]], cols$start)[rows]
    meta$segEnd <- seg_end
    meta$segValue <- seg_value
  }

  options <- list(
    assembly = assembly,
    layout = layout,
    density = bv_require_flag(density, "density"),
    densityBin = genome_positive(density_bin, "density_bin"),
    densityColor = bv_colour(genome_text(density_color, "density_color")),
    gainColor = bv_colour(genome_text(gain_color, "gain_color")),
    lossColor = bv_colour(genome_text(loss_color, "loss_color")),
    valueLabel = genome_text(value_label, "value_label"),
    legendPosition = legend_position
  )
  if (!is.null(tick_color)) {
    options$tickColor <- bv_colour(genome_text(tick_color, "tick_color"))
  }
  if (!is.null(neutral_color)) {
    options$neutralColor <- bv_colour(genome_text(neutral_color, "neutral_color"))
  }
  if (!is.null(color_limit)) {
    options$colorLimit <- genome_positive(color_limit, "color_limit")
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
  if (is.null(legend_title) && is_class) legend_title <- "variant class"
  if (!is.null(legend_title)) {
    options$legendTitle <- genome_text(legend_title, "legend_title")
  }
  if (!is.null(theme)) options$theme <- theme
  options <- bv_titles(options, title, subtitle, caption)
  plotomics_widget(
    "karyotype", columns,
    meta = meta,
    options = options,
    width = width, height = height, element_id = element_id,
    array_meta = c(
      "groups", "groupColors", "segChrom", "segStart", "segEnd", "segValue",
      "bandChrom", "bandStart", "bandEnd", "bandName", "bandStain"
    ),
    array_options = "chromosomes"
  )
}

#' Shiny bindings for the karyotype
#'
#' Output and render functions that put a [karyotype()] widget in a Shiny
#' app or an interactive R Markdown or Quarto document.
#'
#' @param output_id Output variable to read from.
#' @param width,height Element size, passed to
#'   [htmlwidgets::shinyWidgetOutput()].
#' @param expr An expression that generates a [karyotype()] widget.
#' @param env The environment in which to evaluate `expr`.
#' @param quoted Whether `expr` is already quoted. Defaults to `FALSE`.
#' @return `karyotypeOutput()` returns a Shiny output UI element;
#'   `renderKaryotype()` returns a Shiny render function.
#' @examples
#' if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
#'   ui <- shiny::fluidPage(karyotypeOutput("k"))
#'   server <- function(input, output) {
#'     output$k <- renderKaryotype({
#'       # The RUNX1 and WT1 frameshifts of TCGA-AB-3009 (TCGA LAML, hg19).
#'       karyotype(data.frame(
#'         chrom = c(21, 11), pos = c(36252869, 32417909)
#'       ), assembly = "hg19")
#'     })
#'   }
#'   shiny::shinyApp(ui, server)
#' }
#' @name karyotype-shiny
#' @export
karyotypeOutput <- function(output_id, width = "100%", height = "560px") {
  htmlwidgets::shinyWidgetOutput(output_id, "karyotype", width, height,
    package = "plotomics"
  )
}

#' @rdname karyotype-shiny
#' @export
renderKaryotype <- function(expr, env = parent.frame(), quoted = FALSE) {
  if (!quoted) expr <- substitute(expr)
  htmlwidgets::shinyRenderWidget(expr, karyotypeOutput, env, quoted = TRUE)
}
