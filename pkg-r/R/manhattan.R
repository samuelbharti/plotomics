# Points along the whole genome: manhattan() draws the p-values of a GWAS
# and rainfall() the distances between the mutations of one tumour, both on
# the genome component.

#' The column names a GWAS file gives each field, in lower case without
#' punctuation
#' @noRd
gwas_columns <- list(
  chrom = c("chrom", "chromosome", "chr", "seqnames", "seqname", "hmchrom"),
  pos = c(
    "pos", "position", "bp", "basepairlocation", "start", "chromstart",
    "genpos", "hmpos"
  ),
  p = c(
    "p", "pvalue", "pval", "pvalues", "pwald", "plrt", "pboltlmm",
    "pboltlmminf"
  ),
  nlp = c("neglog10pvalue", "neglog10p", "mlog10p", "log10p", "nlog10p"),
  label = c(
    "rsid", "snp", "snpid", "variantid", "markername", "markerid",
    "marker", "id", "label", "gene"
  )
)

#' The columns of a GWAS table, as a list of names, with the scale of the
#' p-values: "p" or "-log10"
#' @noRd
gwas_find <- function(data, chrom, pos, p, label, p_scale, data_arg) {
  p_col <- genome_column(data, p, gwas_columns$p, "p", "p-values", data_arg,
    required = FALSE
  )
  if (is.null(p_col)) {
    p_col <- genome_column(data, NULL, gwas_columns$nlp, "p", "p-values",
      data_arg,
      required = FALSE
    )
    if (is.null(p_col)) {
      stop(sprintf(
        "`%s` has no column of p-values; name it with `p`.", data_arg
      ), call. = FALSE)
    }
    p_scale <- "-log10"
  }
  list(
    chrom = genome_column(data, chrom, gwas_columns$chrom, "chrom",
      "chromosomes", data_arg
    ),
    pos = genome_column(data, pos, gwas_columns$pos, "pos", "positions",
      data_arg
    ),
    p = p_col,
    scale = p_scale,
    # NULL without a label column; read it with [["label"]], since $ would
    # match another name that starts with "label".
    label = genome_column(data, label, gwas_columns$label, "label",
      "labels", data_arg,
      required = !is.null(label)
    )
  )
}

#' -log10 p of each row, NA where the p-value is missing or out of range,
#' with a warning that counts those rows
#' @noRd
gwas_nlp <- function(values, scale, name) {
  v <- bv_require_numeric(values, name)
  if (scale == "p") {
    bad <- !is.finite(v) | v < 0 | v > 1
    what <- "missing or outside 0 to 1"
  } else {
    bad <- is.na(v) | v < 0 | v == -Inf
    what <- "missing or below 0"
  }
  bad[is.na(bad)] <- TRUE
  if (any(bad)) {
    warning(sprintf(
      "%d p-value(s) of `%s` %s are left out.", sum(bad), name, what
    ), call. = FALSE)
  }
  nlp <- if (scale == "p") -log10(v) else v
  nlp[bad] <- NA_real_
  nlp
}

#' A p-value as a label writes it: 5e-8, 1e-5, 0.01
#' @noRd
gwas_p_text <- function(p) {
  sub("e([+-])0*(\\d)", "e\\1\\2", format(p))
}

#' The lead variant of each locus: of the rows over `cut` in -log10 p, the
#' one with the smallest p-value, then the next one more than `window` bp
#' from every lead before it on its chromosome, and so on
#' @noRd
gwas_leads <- function(chrom, pos, nlp, cut, window) {
  hits <- which(is.finite(nlp) & nlp > cut)
  hits <- hits[order(-nlp[hits])]
  key <- genome_key(chrom[hits])
  leads <- integer()
  taken <- list()
  for (j in seq_along(hits)) {
    i <- hits[[j]]
    k <- key[[j]]
    near <- taken[[k]]
    if (!is.null(near) && any(abs(near - pos[[i]]) <= window)) next
    leads <- c(leads, i)
    taken[[k]] <- c(near, pos[[i]])
  }
  leads
}

#' Manhattan plot of a genome-wide association study
#'
#' `manhattan()` draws the p-value of each variant of a GWAS as a point at
#' its position along the whole genome, at its -log10 p, so the strongest
#' associations stand highest. The chromosomes alternate between two
#' colours. A dashed line marks genome-wide significance, p = 5e-8, and a
#' second one the suggestive p = 1e-5. The lead variant of each locus past
#' `label_p` has a label, such as its rsID, clear of the points and of the
#' other labels; a label with no free place is left out.
#'
#' The points are drawn with WebGL: on an NVIDIA GeForce RTX 4060 Ti, the
#' 12,781,522 variants of a whole GWAS draw in 1.11 s once the browser has
#' them. The widget itself still holds every row, and the page of that GWAS
#' weighs about 320 MB: [manhattan_thin()] keeps the 91,696 variants that
#' change the picture, and the page weighs 2.3 MB.
#'
#' The genome axis zooms and pans as in [copy_number()], down to 10 kb. The
#' tooltip gives the label, the locus and the -log10 p of the variant under
#' the pointer.
#'
#' @param data A data frame with a row per variant: its chromosome, its position
#'   in base pairs and its p-value, and optionally a label such as its rsID. The
#'   column names of PLINK, REGENIE, BOLT-LMM and GWAS Catalog files are
#'   recognised, such as `CHR`, `BP`, `P` and `SNP`, or `chromosome`,
#'   `base_pair_location`, `p_value` and `rsid`. A row with a missing position
#'   or p-value is left out, with a warning.
#' @param chrom,pos,p,label The names of the columns of `data` that hold the
#'   chromosome, the position, the p-value and the label of each variant.
#'   `NULL` (the default) finds them by name.
#' @param p_scale `"p"` (the default) when the `p` column holds p-values,
#'   `"-log10"` when it holds -log10 p, as the `LOG10P` column of REGENIE.
#'   A column found by such a name, with `p = NULL`, is read as -log10 p.
#' @param chromosomes The chromosomes to draw, in order, such as `1:22` for
#'   the autosomes. `NULL` (the default) draws every chromosome of the
#'   genome, and X and Y only when a variant is on them.
#' @param significance,suggestive The p-values of the two dashed lines.
#'   `NULL` leaves a line out.
#' @param label_p The p-value under which a locus gets a label on its lead
#'   variant. `NULL` labels none.
#' @param label_window The distance in base pairs within which variants
#'   count as one locus, so that only the lead variant of each locus has a
#'   label.
#' @param chrom_colors The two colours the chromosomes alternate between.
#' @param point_size The diameter of a point in px.
#' @param y_domain The range of -log10 p shown, as `c(low, high)`. `NULL`
#'   (the default) fits it to the data, with 0 in it.
#' @param x_label,y_label Axis titles, each a single string. `y_label` also
#'   names the value in the tooltip.
#' @inheritParams copy_number
#' @return An `htmlwidget` object.
#' @seealso [manhattan_thin()] to thin a whole GWAS first; [rainfall()].
#' @examples
#' # The strongest variant of each autosome in a GWAS of type 2 diabetes in
#' # 394,626 UK Biobank participants, and the second locus on chromosome
#' # 10. GWAS Catalog GCST90468151, on GRCh38 (hg38), CC0.
#' t2d <- data.frame(
#'   chromosome = c(1:10, 10:22),
#'   base_pair_location = c(
#'     241988860, 43304165, 185794638, 156673648, 166947195, 20680447,
#'     69170609, 41067539, 22133285, 92675916, 112995025, 72759870, 4275678,
#'     80143021, 87608690, 23030684, 53765391, 1460224, 862836, 53445569,
#'     44413724, 32125165, 29782554
#'   ),
#'   p_value = c(
#'     8.16e-07, 9.65e-09, 1.45e-06, 1.8e-06, 1.06e-06, 3.14e-08, 7.8e-06,
#'     4.18e-06, 1.37e-09, 2.3e-08, 2.55e-41, 2.7e-06, 4.55e-19, 1.73e-06,
#'     2.41e-05, 2.96e-06, 5.13e-07, 8.31e-07, 1.22e-05, 2.63e-06, 1.37e-06,
#'     1.77e-05, 3.83e-06
#'   ),
#'   rsid = c(
#'     "rs28650852", "rs10179816", "rs143589698", "rs78005425", "rs62388294",
#'     "rs9348441", "rs564829715", "rs117263146", "rs10965250", "rs35906730",
#'     "rs35198068", "rs140130268", "rs76895963", "rs1359790", "rs193197398",
#'     "rs117228714", "rs28562191", "rs11653564", "rs191129092", "rs2617747",
#'     "rs1800961", "rs71193178", "rs187634663"
#'   )
#' )
#' manhattan(t2d,
#'   point_size = 6,
#'   title = "Type 2 diabetes GWAS",
#'   subtitle = "GCST90468151, the strongest variant of each autosome, hg38"
#' )
#' @export
manhattan <- function(data,
                      chrom = NULL,
                      pos = NULL,
                      p = NULL,
                      label = NULL,
                      p_scale = c("p", "-log10"),
                      assembly = c("hg38", "hg19"),
                      chrom_sizes = NULL,
                      chromosomes = NULL,
                      region = NULL,
                      significance = 5e-8,
                      suggestive = 1e-5,
                      label_p = 5e-8,
                      label_window = 5e5,
                      chrom_colors = c("#2B5B8C", "#88AEDC"),
                      point_size = 3,
                      y_domain = NULL,
                      x_label = "chromosome",
                      y_label = "-log10 p",
                      zoom = TRUE,
                      theme = NULL,
                      width = NULL,
                      height = NULL,
                      element_id = NULL,
                      title = NULL,
                      subtitle = NULL,
                      caption = NULL) {
  p_scale <- match.arg(p_scale)
  assembly <- match.arg(assembly)
  if (!is.data.frame(data)) {
    stop("`data` has to be a data frame.", call. = FALSE)
  }
  bv_require_nonempty(nrow(data), "data")
  cols <- gwas_find(data, chrom, pos, p, label, p_scale, "data")
  nlp <- gwas_nlp(data[[cols$p]], cols$scale, cols$p)
  chroms <- as.character(data[[cols$chrom]])
  starts <- bv_require_numeric(data[[cols$pos]], cols$pos)
  keep <- !is.na(nlp) & is.finite(starts)
  if (!any(keep)) {
    stop("`data` has no variant with a position and a p-value.",
      call. = FALSE
    )
  }
  nlp <- nlp[keep]
  chroms <- chroms[keep]
  starts <- starts[keep]
  labels <- if (!is.null(cols[["label"]])) {
    as.character(data[[cols[["label"]]]])[keep]
  }
  zero <- nlp == Inf
  if (any(zero)) {
    top <- if (any(!zero)) max(nlp[!zero]) else -log10(.Machine$double.xmin)
    nlp[zero] <- top
    warning(sprintf(paste0(
      "%d p-value(s) of 0 are drawn at the highest -log10 p of the ",
      "others, %s."
    ), sum(zero), format(signif(top, 4))), call. = FALSE)
  }
  sizes <- genome_sizes(assembly, chrom_sizes)
  genome_check_rows(chroms, starts, sizes, "variant(s)")
  # Whole positions go as int32, half the bytes of float64, and exact.
  if (all(starts == round(starts)) && max(abs(starts)) < .Machine$integer.max) {
    starts <- as.integer(starts)
  }

  ref <- list()
  for (line in list(significance, suggestive)) {
    if (is.null(line)) next
    if (!is.numeric(line) || length(line) != 1L || !is.finite(line) ||
      line <= 0 || line >= 1) {
      stop(
        "`significance` and `suggestive` have to be single p-values ",
        "between 0 and 1, or NULL.",
        call. = FALSE
      )
    }
    ref[[length(ref) + 1L]] <- list(
      y = -log10(line), label = paste("p =", gwas_p_text(line))
    )
  }

  columns <- list(chrom = chroms, start = starts, value = nlp)
  meta <- list()
  if (!is.null(labels)) {
    columns$label <- labels
    if (!is.null(label_p)) {
      if (!is.numeric(label_p) || length(label_p) != 1L ||
        !is.finite(label_p) || label_p <= 0 || label_p > 1) {
        stop("`label_p` has to be a single p-value above 0, or NULL.",
          call. = FALSE
        )
      }
      window <- genome_positive(label_window, "label_window")
      leads <- gwas_leads(chroms, starts, nlp, -log10(label_p), window)
      leads <- leads[!is.na(labels[leads]) & labels[leads] != ""]
      meta <- list(
        labelChrom = chroms[leads], labelPos = as.numeric(starts[leads]),
        labelText = labels[leads], labelValue = nlp[leads]
      )
    }
  }
  if (!is.character(chrom_colors) || length(chrom_colors) != 2L ||
    anyNA(chrom_colors)) {
    stop("`chrom_colors` has to be two colours.", call. = FALSE)
  }
  options <- list(
    kind = "points",
    colorBy = "chromosome",
    chromColors = bv_colour(unname(chrom_colors)),
    pointSize = genome_positive(point_size, "point_size"),
    refLines = ref
  )
  options <- genome_options(
    options, assembly, chrom_sizes, chromosomes, region, y_domain,
    x_label, y_label, zoom, "none", NULL, theme
  )
  options <- bv_titles(options, title, subtitle, caption)
  plotomics_widget(
    "genome", columns,
    meta = meta,
    options = options,
    width = width, height = height, element_id = element_id,
    array_meta = c("labelChrom", "labelPos", "labelText", "labelValue"),
    array_options = c("chromosomes", "yDomain", "refLines", "chromColors")
  )
}

#' Thin the variants of a GWAS for a Manhattan plot
#'
#' `manhattan_thin()` keeps the rows of a GWAS that change the picture of a
#' Manhattan plot: every variant with a p-value under `keep_p`, and of the
#' others only the one with the smallest p-value in each cell of a grid,
#' `bin_size` base pairs along each chromosome by `step` in -log10 p. The
#' weak variants number in the millions and lie on top of each other, so
#' one per cell draws the same cloud. A GWAS of 12.8 million variants
#' thins to about 92,000 rows.
#'
#' @param data A data frame with a row per variant, as for [manhattan()].
#' @param chrom,pos,p The names of the columns of `data` that hold the
#'   chromosome, the position and the p-value of each variant. `NULL` (the
#'   default) finds them by name, as [manhattan()] does.
#' @param p_scale `"p"` (the default) or `"-log10"`, as for [manhattan()].
#' @param keep_p The p-value under which every variant is kept.
#' @param bin_size The width of a cell of the grid, in base pairs.
#' @param step The height of a cell of the grid, in -log10 p.
#' @return The kept rows of `data`, in their order. A row with a missing or
#'   out of range p-value is left out, with a warning.
#' @seealso [manhattan()] to draw them.
#' @examples
#' # Fifteen variants in 3 kb around the lead variant of chromosome 10 in a
#' # GWAS of type 2 diabetes (GCST90468151, hg38). The six with p < 1e-3
#' # are kept, and of the nine others the one with the smallest p-value in
#' # each 0.5 of -log10 p.
#' gwas <- data.frame(
#'   chrom = 10,
#'   pos = c(
#'     112994041, 112994312, 112994329, 112995025, 112995089, 112995098,
#'     112995403, 112995930, 112996110, 112996282, 112996320, 112996365,
#'     112996568, 112996678, 112996700
#'   ),
#'   p = c(
#'     1.33e-08, 3.37e-41, 1.69e-35, 2.55e-41, 0.932, 0.126, 0.707, 0.435,
#'     0.2, 8.87e-36, 0.00254, 0.572, 0.255, 0.91, 0.000988
#'   ),
#'   rsid = c(
#'     "rs34347733", "rs34872471", "rs7901695", "rs35198068", "rs565855914",
#'     "rs113562445", "rs142171284", "rs111970335", "rs189483932",
#'     "rs4506565", "rs139031044", "rs553239365", "rs557003284",
#'     "rs190785161", "rs117987174"
#'   )
#' )
#' manhattan_thin(gwas, step = 0.5)
#' @export
manhattan_thin <- function(data,
                           chrom = NULL,
                           pos = NULL,
                           p = NULL,
                           p_scale = c("p", "-log10"),
                           keep_p = 1e-3,
                           bin_size = 1e6,
                           step = 0.1) {
  p_scale <- match.arg(p_scale)
  if (!is.data.frame(data)) {
    stop("`data` has to be a data frame.", call. = FALSE)
  }
  bv_require_nonempty(nrow(data), "data")
  cols <- gwas_find(data, chrom, pos, p, NULL, p_scale, "data")
  if (!is.numeric(keep_p) || length(keep_p) != 1L || !is.finite(keep_p) ||
    keep_p <= 0 || keep_p > 1) {
    stop("`keep_p` has to be a single p-value above 0.", call. = FALSE)
  }
  bin_size <- genome_positive(bin_size, "bin_size")
  step <- genome_positive(step, "step")
  # Few vectors as long as `data` are made: with millions of rows, the
  # time goes to collecting them.
  v <- bv_require_numeric(data[[cols$p]], cols$p)
  is_p <- cols$scale == "p"
  ok <- if (is_p) v >= 0 & v <= 1 else v >= 0
  ok[is.na(ok)] <- FALSE
  if (!all(ok)) {
    warning(sprintf(
      "%d p-value(s) of `%s` %s are left out.", sum(!ok), cols$p,
      if (is_p) "missing or outside 0 to 1" else "missing or below 0"
    ), call. = FALSE)
  }
  starts <- bv_require_numeric(data[[cols$pos]], cols$pos)
  ok <- ok & is.finite(starts)
  strong <- if (is_p) v < keep_p else v > -log10(keep_p)
  weak <- which(ok & !strong)
  strong <- which(ok & strong)
  if (length(weak)) {
    nlp <- if (is_p) -log10(v[weak]) else v[weak]
    chroms <- as.character(data[[cols$chrom]][weak])
    # One code per chromosome key, so "chr7" and "7" share a cell; each
    # distinct name is read once.
    names <- unique(chroms)
    keys <- genome_key(names)
    code <- match(keys, unique(keys))[match(chroms, names)]
    rm(chroms)
    bin <- floor(starts[weak] / bin_size)
    bin <- bin - min(bin)
    lvl <- floor(nlp / step)
    lvl <- lvl - min(lvl)
    cell <- (code * (max(bin) + 1) + bin) * (max(lvl) + 1) + lvl
    rm(code, bin, lvl)
    o <- order(cell, -nlp, method = "radix")
    cell <- cell[o]
    weak <- weak[o[c(TRUE, cell[-1L] != cell[-length(cell)])]]
  }
  data[sort(c(strong, weak)), , drop = FALSE]
}

#' The six classes of single base substitutions, on the pyrimidine strand
#' @noRd
snv_classes <- c("C>A", "C>G", "C>T", "T>A", "T>C", "T>G")

#' The class of each substitution read on the pyrimidine strand, so that
#' G>T reads C>A; NA for anything but one base to another
#' @noRd
snv_class <- function(ref, alt) {
  ref <- toupper(trimws(as.character(ref)))
  alt <- toupper(trimws(as.character(alt)))
  ok <- !is.na(ref) & !is.na(alt) & ref %in% c("A", "C", "G", "T") &
    alt %in% c("A", "C", "G", "T") & ref != alt
  flip <- ok & ref %in% c("A", "G")
  comp <- c(A = "T", C = "G", G = "C", T = "A")
  ref[flip] <- comp[ref[flip]]
  alt[flip] <- comp[alt[flip]]
  out <- paste0(ref, ">", alt)
  out[!ok] <- NA_character_
  out
}

#' The single base substitutions of one sample of `variants`, for
#' rainfall() and kataegis(): their chromosome, position, class, bases and
#' gene
#' @noRd
rainfall_snvs <- function(variants, sample, chrom, pos, ref, alt,
                          sample_column, gene) {
  if (!is.data.frame(variants)) {
    stop("`variants` has to be a data frame.", call. = FALSE)
  }
  bv_require_nonempty(nrow(variants), "variants")
  find <- function(given, candidates, arg, what, required = TRUE) {
    genome_column(variants, given, candidates, arg, what, "variants",
      required = required
    )
  }
  cols <- list(
    chrom = find(chrom, gwas_columns$chrom, "chrom", "chromosomes"),
    pos = find(pos,
      c("startposition", "pos", "position", "start", "startbp", "chromstart"),
      "pos", "positions"
    ),
    ref = find(ref,
      c("referenceallele", "ref", "refallele", "reference"),
      "ref", "reference bases"
    ),
    alt = find(alt,
      c("tumorseqallele2", "alt", "altallele", "alternate", "tumorseqallele"),
      "alt", "alternative bases"
    ),
    sample = find(sample_column,
      c("tumorsamplebarcode", "sample", "sampleid", "samplename", "barcode"),
      "sample_column", "samples",
      required = FALSE
    ),
    gene = find(gene,
      c("hugosymbol", "gene", "symbol", "genesymbol", "genename"),
      "gene", "genes",
      required = FALSE
    )
  )
  rows <- seq_len(nrow(variants))
  if (!is.null(cols$sample)) {
    samples <- as.character(variants[[cols$sample]])
    distinct <- unique(samples[!is.na(samples)])
    if (is.null(sample)) {
      if (length(distinct) > 1L) {
        stop(sprintf(
          "`variants` holds %d samples; pick one with `sample`, such as \"%s\".",
          length(distinct), distinct[[1]]
        ), call. = FALSE)
      }
    } else {
      sample <- genome_text(sample, "sample")
      if (!sample %in% distinct) {
        stop(sprintf(
          "`variants` has no sample \"%s\" in its column %s.",
          sample, cols$sample
        ), call. = FALSE)
      }
      rows <- which(!is.na(samples) & samples == sample)
    }
  } else if (!is.null(sample)) {
    stop("`sample` needs a sample column in `variants`.", call. = FALSE)
  }
  refs <- as.character(variants[[cols$ref]])[rows]
  alts <- as.character(variants[[cols$alt]])[rows]
  cls <- snv_class(refs, alts)
  chroms <- as.character(variants[[cols$chrom]])[rows]
  starts <- bv_require_numeric(variants[[cols$pos]], cols$pos)[rows]
  genes <- if (!is.null(cols$gene)) as.character(variants[[cols$gene]])[rows]
  snv <- which(!is.na(cls) & is.finite(starts) & !is.na(chroms))
  if (!length(snv)) {
    stop("`variants` has no single base substitution.", call. = FALSE)
  }
  list(
    chrom = chroms[snv], start = starts[snv], class = cls[snv],
    ref = refs[snv], alt = alts[snv],
    gene = if (!is.null(genes)) genes[snv]
  )
}

#' Kataegis foci: runs of `min_snvs` or more substitutions on one
#' chromosome whose mean distance to the next is `max_distance` bp or less
#'
#' The rule maftools::rainfallPlot() documents (detect_kataegis_chr() in
#' maftools 2.28): a window of `min_snvs` consecutive substitutions moves
#' along each chromosome until their mean distance is `max_distance` or
#' less; it then takes in the next while the mean stays there, and the
#' substitutions in it make one focus. The window starts again with the
#' `min_snvs` substitutions after the focus.
#' @noRd
kataegis_foci <- function(chroms, starts, min_snvs = 6L, max_distance = 1000) {
  key <- genome_key(chroms)
  num <- suppressWarnings(as.numeric(ifelse(grepl("^[0-9]+$", key), key, NA)))
  num[key %in% "X"] <- 23
  num[key %in% "Y"] <- 24
  num[key %in% "M"] <- 25
  o <- order(is.na(num), num, key, starts, method = "radix")
  runs <- split(o, factor(key[o], levels = unique(key[o])))
  chrom <- character(0)
  first <- numeric(0)
  last <- numeric(0)
  snvs <- integer(0)
  for (idx in runs) {
    p <- starts[idx]
    n <- length(p)
    s <- 1L
    e <- min_snvs
    while (e <= n) {
      if ((p[e] - p[s]) / (e - s) > max_distance) {
        s <- s + 1L
        e <- e + 1L
        next
      }
      while (e < n && (p[e + 1L] - p[s]) / (e + 1L - s) <= max_distance) {
        e <- e + 1L
      }
      chrom <- c(chrom, chroms[idx[1L]])
      first <- c(first, p[s])
      last <- c(last, p[e])
      snvs <- c(snvs, e - s + 1L)
      s <- e + 1L
      e <- s + min_snvs - 1L
    }
  }
  size <- last - first
  data.frame(
    chrom = chrom, start = first, end = last, size = size, snvs = snvs,
    mean_distance = size / (snvs - 1L), stringsAsFactors = FALSE
  )
}

#' The kataegis foci as the regions of the genome plot, the focus with the
#' most substitutions first so that its label goes first
#' @noRd
kataegis_regions <- function(foci) {
  f <- foci[order(-foci$snvs, seq_len(nrow(foci))), , drop = FALSE]
  size <- ifelse(f$size < 1000, sprintf("%.0f bp", f$size),
    ifelse(f$size < 1e6, sprintf("%.1f kb", f$size / 1e3),
      sprintf("%.1f Mb", f$size / 1e6)
    )
  )
  list(
    regionChrom = f$chrom, regionStart = f$start, regionEnd = f$end,
    regionText = paste0("chr", genome_key(f$chrom), ", ", size)
  )
}

#' Kataegis foci of a tumour
#'
#' `kataegis()` finds the kataegis foci among the single base substitutions
#' of one sample: runs of six or more substitutions on one chromosome whose
#' mean distance to the next is 1,000 bp or less. It follows the rule of
#' `rainfallPlot()` in the R package maftools (Mayakonda et al. 2018,
#' Genome Research, doi:10.1101/gr.239244.118): a window of six consecutive
#' substitutions moves along each chromosome until their mean distance is
#' 1,000 bp or less; it then takes in the next substitution while the mean
#' stays there, and the substitutions in it make one focus. The window
#' starts again with the six substitutions after the focus. The code of
#' maftools 2.28 starts it again with seven, so it leaves out a focus of
#' exactly six that follows another on the same chromosome, such as the one
#' at 136.1 Mb on chromosome 8 of the breast cancer TCGA-A8-A08B.
#' [rainfall()] marks the foci on the plot.
#'
#' @inheritParams rainfall
#' @param sample The sample to read, when `variants` holds several.
#' @param chrom,pos,ref,alt,sample_column The names of the columns of
#'   `variants` that hold the chromosome, the position, the reference base,
#'   the alternative base and the sample of each variant. `NULL` (the
#'   default) finds them by name.
#' @param min_snvs The fewest substitutions in a focus.
#' @param max_distance The largest mean distance between the substitutions
#'   of a focus, in base pairs.
#' @return A data frame with a row per focus, in the order of the
#'   chromosomes and the positions: `chrom`, the `start` and `end` of the
#'   focus (the positions of its first and last substitution), its `size`
#'   in base pairs, the number of substitutions in it (`snvs`) and their
#'   mean distance (`mean_distance`).
#' @seealso [rainfall()].
#' @examples
#' # 22 SNVs of the breast cancer TCGA-A8-A08B on chromosome 8, from
#' # brca.maf.gz in maftools (TCGA BRCA, hg19).
#' snv <- data.frame(
#'   Chromosome = "8",
#'   Start_Position = c(
#'     124090377, 124090506, 124091009, 124091018, 124091656, 124091805,
#'     124091827, 124091831, 124092011, 124092129, 124092228, 124093190,
#'     124094558, 124094929, 124095002, 124095118, 124095583, 124096160,
#'     124096205, 124096282, 124096356, 124096810
#'   ),
#'   Reference_Allele = "G",
#'   Tumor_Seq_Allele2 = c("A", "C", rep("A", 20))
#' )
#' kataegis(snv)
#' @export
kataegis <- function(variants,
                     sample = NULL,
                     chrom = NULL,
                     pos = NULL,
                     ref = NULL,
                     alt = NULL,
                     sample_column = NULL,
                     min_snvs = 6,
                     max_distance = 1000) {
  if (!is.numeric(min_snvs) || length(min_snvs) != 1L ||
    !is.finite(min_snvs) || min_snvs < 2 || min_snvs != round(min_snvs)) {
    stop("`min_snvs` has to be a whole number of 2 or more.", call. = FALSE)
  }
  if (!is.numeric(max_distance) || length(max_distance) != 1L ||
    !is.finite(max_distance) || max_distance <= 0) {
    stop("`max_distance` has to be a single number above 0.", call. = FALSE)
  }
  s <- rainfall_snvs(
    variants, sample, chrom, pos, ref, alt, sample_column, NULL
  )
  kataegis_foci(s$chrom, s$start, as.integer(min_snvs), max_distance)
}

#' Rainfall plot of the mutations of a tumour
#'
#' `rainfall()` draws each single base substitution of one sample at its
#' position along the genome and at its distance to the substitution
#' before it on the same chromosome, on a log scale. Most lie a megabase or
#' more from the one before, near the top; a run of points far down, each a
#' few hundred base pairs from the next, is a cluster of mutations such as
#' kataegis. Each point takes the colour
#' of its class read on the pyrimidine strand: C>A, C>G, C>T, T>A, T>C or
#' T>G, so G>T counts as C>A.
#'
#' The first substitution of each chromosome has none before it and is left
#' out, and so are other variants, such as insertions and deletions. The
#' genome axis zooms and pans as in [copy_number()], and the tooltip gives
#' the gene and the change, the locus, the distance and the class of the
#' substitution under the pointer.
#'
#' With `kataegis = TRUE` (the default), a bracket over the plot marks each
#' kataegis focus that [kataegis()] finds, with its chromosome and its size
#' over it. A label with no room clear of the others is left out; zoom in
#' to read it.
#'
#' @param variants A data frame with a row per variant, such as a MAF: its
#'   chromosome, its position, its reference and its alternative base, and
#'   optionally its sample and gene. The column names of MAF and VCF files are
#'   recognised, such as `Chromosome`, `Start_Position`, `Reference_Allele`,
#'   `Tumor_Seq_Allele2`, `Tumor_Sample_Barcode` and `Hugo_Symbol`, or `CHROM`,
#'   `POS`, `REF` and `ALT`.
#' @param sample The sample to draw, when `variants` holds several.
#' @param chrom,pos,ref,alt,sample_column,gene The names of the columns of
#'   `variants` that hold the chromosome, the position, the reference base,
#'   the alternative base, the sample and the gene of each variant. `NULL`
#'   (the default) finds them by name.
#' @param chromosomes The chromosomes to draw, in order, such as `1:22` for
#'   the autosomes. `NULL` (the default) draws every chromosome of the
#'   genome, and X and Y only when a variant is on them.
#' @param class_colors The colours of the six classes, in the order C>A,
#'   C>G, C>T, T>A, T>C, T>G. `NULL` (the default) takes the first six of
#'   `theme$categorical`, as [profile()] colours the same classes.
#' @param point_size The diameter of a point in px.
#' @param y_domain The range of distances shown, as `c(low, high)` in base
#'   pairs, both above 0. `NULL` (the default) runs from the power of ten
#'   under the shortest distance to the one over the longest.
#' @param x_label,y_label Axis titles, each a single string. `y_label` also
#'   names the distance in the tooltip.
#' @param legend_title The title of the legend of the classes.
#' @param kataegis Whether to mark the kataegis foci, as [kataegis()] finds
#'   them with its defaults.
#' @inheritParams copy_number
#' @return An `htmlwidget` object.
#' @seealso [kataegis()] for the table of the foci, [manhattan()].
#' @examples
#' # Three clusters of SNVs of the breast cancer TCGA-A8-A08B, from
#' # brca.maf.gz in maftools, on hg19: two of five SNVs on chromosome 17
#' # and one of 22 on chromosome 8, most of them C>T on the pyrimidine
#' # strand.
#' snv <- data.frame(
#'   Chromosome = rep(c("17", "8"), c(10, 22)),
#'   Start_Position = c(
#'     39094891, 39094915, 39095031, 39095172, 39095267, 40070020, 40070051,
#'     40070158, 40070160, 40070193, 124090377, 124090506, 124091009,
#'     124091018, 124091656, 124091805, 124091827, 124091831, 124092011,
#'     124092129, 124092228, 124093190, 124094558, 124094929, 124095002,
#'     124095118, 124095583, 124096160, 124096205, 124096282, 124096356,
#'     124096810
#'   ),
#'   Reference_Allele = rep(c("C", "G"), c(5, 27)),
#'   Tumor_Seq_Allele2 = c(
#'     "T", "T", "G", "T", "T", "C", "A", "A", "A", "C", "A", "C",
#'     rep("A", 20)
#'   )
#' )
#' rainfall(snv,
#'   assembly = "hg19", chromosomes = c(8, 17), point_size = 6,
#'   title = "Clustered mutations in a breast cancer",
#'   subtitle = "TCGA BRCA TCGA-A8-A08B, 30 SNVs on hg19"
#' )
#'
#' \donttest{
#' # Every SNV of the tumour, read from the maftools repository.
#' url <- paste0(
#'   "https://raw.githubusercontent.com/PoisonAlien/maftools/master/",
#'   "inst/extdata/brca.maf.gz"
#' )
#' maf_file <- tempfile(fileext = ".maf.gz")
#' maf <- tryCatch(
#'   {
#'     utils::download.file(url, maf_file, mode = "wb", quiet = TRUE)
#'     read.delim(maf_file)
#'   },
#'   error = function(e) NULL
#' )
#' if (!is.null(maf)) {
#'   rainfall(maf,
#'     assembly = "hg19",
#'     title = "Rainfall plot of a breast cancer",
#'     subtitle = "TCGA BRCA TCGA-A8-A08B, SNVs on hg19"
#'   )
#' }
#' unlink(maf_file)
#' }
#' @export
rainfall <- function(variants,
                     sample = NULL,
                     chrom = NULL,
                     pos = NULL,
                     ref = NULL,
                     alt = NULL,
                     sample_column = NULL,
                     gene = NULL,
                     assembly = c("hg38", "hg19"),
                     chrom_sizes = NULL,
                     chromosomes = NULL,
                     region = NULL,
                     class_colors = NULL,
                     point_size = 4,
                     y_domain = NULL,
                     x_label = "chromosome",
                     y_label = "intermutation distance (bp)",
                     zoom = TRUE,
                     legend_position = c("top", "right", "bottom", "none"),
                     legend_title = "substitution",
                     kataegis = TRUE,
                     theme = NULL,
                     width = NULL,
                     height = NULL,
                     element_id = NULL,
                     title = NULL,
                     subtitle = NULL,
                     caption = NULL) {
  assembly <- match.arg(assembly)
  legend_position <- match.arg(legend_position)
  if (!is.logical(kataegis) || length(kataegis) != 1L || is.na(kataegis)) {
    stop("`kataegis` has to be TRUE or FALSE.", call. = FALSE)
  }
  s <- rainfall_snvs(
    variants, sample, chrom, pos, ref, alt, sample_column, gene
  )
  sizes <- genome_sizes(assembly, chrom_sizes)
  genome_check_rows(s$chrom, s$start, sizes, "substitution(s)")

  # The distance of each substitution to the one before it on its
  # chromosome; the first of each chromosome has none.
  key <- genome_key(s$chrom)
  o <- order(key, s$start, method = "radix")
  key <- key[o]
  dist <- c(NA_real_, diff(s$start[o]))
  dist[c(TRUE, key[-1L] != key[-length(key)])] <- NA_real_
  keep <- is.finite(dist) & dist > 0
  o <- o[keep]
  dist <- dist[keep]
  if (!length(o)) {
    stop(
      "`variants` has no two substitutions on one chromosome, so no ",
      "distance to draw.",
      call. = FALSE
    )
  }
  change <- paste0(
    toupper(trimws(s$ref[o])), ">", toupper(trimws(s$alt[o]))
  )
  label <- if (is.null(s$gene)) {
    change
  } else {
    g <- s$gene[o]
    ifelse(is.na(g) | g == "" | g == "Unknown", change, paste(g, change))
  }
  columns <- list(
    chrom = s$chrom[o], start = s$start[o], value = dist, group = s$class[o],
    label = label
  )
  meta <- list(groups = snv_classes)
  if (kataegis) {
    foci <- kataegis_foci(s$chrom, s$start)
    if (nrow(foci)) meta <- c(meta, kataegis_regions(foci))
  }
  if (!is.null(class_colors)) {
    if (!is.character(class_colors) || length(class_colors) != 6L ||
      anyNA(class_colors)) {
      stop("`class_colors` has to be six colours.", call. = FALSE)
    }
    meta$groupColors <- bv_colour(unname(class_colors))
  }
  options <- list(
    kind = "points",
    yScale = "log",
    colorBy = "group",
    pointSize = genome_positive(point_size, "point_size")
  )
  if (!is.null(y_domain)) {
    y_domain <- track_range(y_domain, "y_domain")
    if (y_domain[[1]] <= 0) {
      stop("`y_domain` has to be two distances above 0.", call. = FALSE)
    }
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
    array_meta = c(
      "groups", "groupColors", "regionChrom", "regionStart", "regionEnd",
      "regionText"
    ),
    array_options = c("chromosomes", "yDomain")
  )
}
