# copy_number(), gistic() and gistic_peaks(): values along the genome.

genome_json <- function(w) {
  x <- w$preRenderHook(w)$x
  as.character(jsonlite::toJSON(x, auto_unbox = TRUE, null = "null", na = "null"))
}

# Segments of TCGA-AB-2878 from LAML_CBS_segments.tsv.gz in maftools (hg19).
seg_2878 <- data.frame(
  Sample = "TCGA-AB-2878",
  Chromosome = c(1, 5, 8, 16),
  Start.bp = c(3218610, 89908905, 28805908, 60271831),
  End.bp = c(79950786, 157726274, 42933372, 79288687),
  Num.Markers = c(43187, 38621, 7966, 11302),
  Seg.CN = c(0.88699, -0.935564, 0.839521, -0.725087)
)

test_that("copy_number() finds the columns of a CBS table and sends them", {
  w <- copy_number(seg_2878, assembly = "hg19")
  expect_s3_class(w, "genome")
  cols <- w$x$data$columns
  expect_identical(cols$chrom, c("1", "5", "8", "16"))
  expect_identical(cols$start, seg_2878$Start.bp)
  expect_identical(cols$end, seg_2878$End.bp)
  expect_identical(cols$value, seg_2878$Seg.CN)
  expect_identical(cols$label, rep("TCGA-AB-2878", 4))
  # One sample: no groups to fade.
  expect_null(cols$group)
  o <- w$x$options
  expect_identical(o$kind, "segments")
  expect_identical(o$assembly, "hg19")
  expect_identical(o$colorBy, "value")
  expect_identical(o$gainColor, "#B2182B")
  expect_identical(o$lossColor, "#2166AC")
  expect_identical(o$segmentWidth, 3)
  expect_identical(o$xLabel, "chromosome")
  expect_identical(o$yLabel, "log2 copy number ratio")
  expect_identical(o$legendPosition, "top")
  expect_true(o$zoom)
  expect_identical(w$sizingPolicy$defaultHeight, 420)
})

test_that("copy_number() reads the names of other segment files", {
  cbs <- data.frame(
    ID = c("s1", "s1", "s2"), chrom = c("chr7", "chrX", "23"),
    loc.start = c(1e6, 2e6, 3e6), loc.end = c(2e6, 3e6, 4e6),
    num.mark = c(10, 20, 30), seg.mean = c(-0.5, 0.2, 0.1)
  )
  w <- copy_number(cbs)
  cols <- w$x$data$columns
  expect_identical(cols$chrom, c("chr7", "chrX", "23"))
  expect_identical(cols$value, c(-0.5, 0.2, 0.1))
  # Two samples: each is a group, in order of first appearance.
  expect_identical(cols$group, c("s1", "s1", "s2"))
  expect_identical(w$x$data$meta$groups, c("s1", "s2"))
  gdc <- data.frame(
    GDC_Aliquot = "a", Chromosome = "1", Start = 1, End = 10,
    Num_Probes = 5, Segment_Mean = 0.3
  )
  expect_identical(copy_number(gdc)$x$data$columns$value, 0.3)
  named <- data.frame(c = "2", a = 5, b = 9, v = -1)
  w <- copy_number(named, chrom = "c", start = "a", end = "b", value = "v")
  expect_identical(w$x$data$columns$start, 5)
})

test_that("copy_number() says which column it cannot find", {
  expect_error(
    copy_number(data.frame(chrom = 1, start = 1, end = 2)),
    "`segments` has no column of segment means; name it with `value`."
  )
  expect_error(
    copy_number(seg_2878, value = "nope"),
    "`value` has to name a column of `segments`."
  )
  expect_error(copy_number(list(a = 1)), "`segments` has to be a data frame.")
  expect_error(
    copy_number(data.frame(chrom = 1, start = 1, end = 2, value = 0),
      color_by = "sample"
    ),
    "needs a sample column"
  )
})

test_that("copy_number() warns about chromosomes and ends the genome lacks", {
  odd <- data.frame(
    chrom = c("1", "chrUn_gl000220", "1"), start = c(1, 1, 1),
    end = c(1e6, 1e6, 249250000), value = c(0, 0, 0)
  )
  expect_warning(
    copy_number(odd, assembly = "hg19"),
    "1 segment\\(s\\) on chromosomes the genome does not have \\(chrUn_gl000220\\)"
  )
  # 249,250,000 is inside chromosome 1 of hg19 and past its end in hg38.
  expect_no_warning(copy_number(odd[c(1, 3), ], assembly = "hg19"))
  expect_warning(
    copy_number(odd[c(1, 3), ]),
    "1 segment\\(s\\) end past the end of their chromosome; check that `assembly`"
  )
})

test_that("copy_number() sends its options", {
  w <- copy_number(
    seg_2878,
    assembly = "hg19", chromosomes = 1:22, region = "chr5",
    color_by = "sample", gain_color = "firebrick", loss_color = "grey20",
    neutral_color = "white", color_limit = 1.5, y_domain = c(-2, 2),
    x_label = NULL, y_label = "segment mean", segment_width = 2,
    zoom = FALSE, legend_position = "right", legend_title = "patient",
    title = "Copy number", subtitle = "TCGA LAML"
  )
  o <- w$x$options
  expect_identical(o$chromosomes, as.character(1:22))
  expect_identical(o$region, "chr5")
  expect_identical(o$colorBy, "group")
  expect_identical(o$gainColor, "firebrick")
  expect_identical(o$lossColor, "#333333")
  expect_identical(o$neutralColor, "white")
  expect_identical(o$colorLimit, 1.5)
  expect_identical(o$yDomain, c(-2, 2))
  expect_null(o$xLabel)
  expect_identical(o$segmentWidth, 2)
  expect_false(o$zoom)
  expect_identical(o$legendPosition, "right")
  expect_identical(o$legendTitle, "patient")
  expect_identical(o$title, "Copy number")
  expect_identical(w$x$data$columns$group, rep("TCGA-AB-2878", 4))
  # A single chromosome stays an array.
  json <- genome_json(copy_number(seg_2878[1, ], chromosomes = "1"))
  expect_match(json, '"chromosomes":["1"]', fixed = TRUE)
  expect_error(copy_number(seg_2878, segment_width = 0), "segment_width")
  expect_error(copy_number(seg_2878, y_domain = c(2, 1)), "y_domain")
})

test_that("copy_number() takes the chromosome sizes of another genome", {
  mm10 <- c(chr1 = 195471971, chr2 = 182113224, chrX = 171031299)
  seg <- data.frame(chrom = c("chr1", "chrX"), start = 1, end = 1e6, value = 1)
  w <- copy_number(seg, chrom_sizes = mm10)
  expect_identical(
    w$x$options$chromSizes,
    list(names = I(names(mm10)), lengths = I(unname(mm10)))
  )
  json <- genome_json(copy_number(seg[1, ], chrom_sizes = mm10[1]))
  expect_match(json, '"chromSizes":{"names":["chr1"],"lengths":[195471971]}',
    fixed = TRUE
  )
  frame <- data.frame(name = names(mm10), length = unname(mm10))
  expect_identical(
    copy_number(seg, chrom_sizes = frame)$x$options$chromSizes$names,
    I(names(mm10))
  )
  expect_warning(
    copy_number(data.frame(chrom = "chr3", start = 1, end = 2, value = 0),
      chrom_sizes = mm10
    ),
    "genome does not have \\(chr3\\)"
  )
  expect_error(copy_number(seg, chrom_sizes = c(1, 2)), "chrom_sizes")
})

test_that("copy_number() sends 500,000 segments as binary", {
  n <- 500000
  big <- data.frame(
    sample = rep(sprintf("s%03d", 1:500), each = 1000),
    chrom = rep(rep(as.character(1:20), each = 50), 500),
    start = rep((0:49) * 1e6 + 1, 10000),
    value = rep(c(-0.5, 0, 0.5, 1), n / 4)
  )
  big$end <- big$start + 9e5
  w <- copy_number(big)
  x <- w$preRenderHook(w)$x
  expect_true(nchar(x$buffer) > 0)
  expect_setequal(
    vapply(x$schema$columns, `[[`, "", "name"),
    c("start", "end", "value")
  )
  expect_setequal(
    vapply(x$schema$text, `[[`, "", "name"),
    c("chrom", "label", "group")
  )
})

# The first rows of scores.gistic of the TCGA LAML run in maftools, with
# the regions of its KMT2A and 5q31.2 peaks.
scores_laml <- data.frame(
  Type = c("Amp", "Amp", "Amp", "Del", "Del"),
  Chromosome = c(1, 11, 11, 5, 5),
  Start = c(3218610, 118345896, 118339575, 138609609, 1e6),
  End = c(14313480, 118349414, 118345794, 138619622, 2e6),
  `-log10(q-value)` = c(0.19127, 7.941179, 5.520175, 6.88704, 0.1),
  `G-score` = c(0.021761, 0.189224, 0.142557, 0.109965, 0.01),
  check.names = FALSE
)

test_that("gistic() draws deletions below the axis and fades q >= cutoff", {
  w <- gistic(scores_laml, assembly = "hg19")
  cols <- w$x$data$columns
  expect_identical(cols$value, c(0.021761, 0.189224, 0.142557, -0.109965, -0.01))
  expect_identical(cols$highlight, c(0L, 1L, 1L, 1L, 0L))
  # The tooltip names the direction, gives the G-score as the file has it
  # and the q-value of the region.
  expect_identical(cols$label, c(rep("amplification", 3), rep("deletion", 2)))
  expect_identical(cols$tipValue, scores_laml$`G-score`)
  expect_identical(cols$detail, c(
    "q-value: 0.644", "q-value: 1.15e-08", "q-value: 3.02e-06",
    "q-value: 1.3e-07", "q-value: 0.794"
  ))
  o <- w$x$options
  expect_identical(o$kind, "bars")
  expect_identical(o$colorBy, "sign")
  expect_identical(o$gainLabel, "amplification")
  expect_identical(o$lossLabel, "deletion")
  expect_identical(o$fadedLabel, "q \u2265 0.25")
  expect_identical(o$yLabel, "G-score")
  # A line at the lowest significant G-score on each side.
  expect_identical(o$refLines, list(
    list(y = 0.142557, label = "q = 0.25"),
    list(y = -0.109965, label = "q = 0.25")
  ))
  # read.delim() without check.names = FALSE gives other names.
  plain <- scores_laml
  names(plain) <- c("Type", "Chromosome", "Start", "End", "X.log10.q.value.", "G.score")
  expect_identical(gistic(plain, assembly = "hg19")$x$data$columns$value, cols$value)
  expect_identical(
    gistic(scores_laml, q_cutoff = 1e-7, assembly = "hg19")$x$data$columns$highlight,
    c(0L, 1L, 0L, 0L, 0L)
  )
  expect_error(gistic(scores_laml, q_cutoff = 0), "q_cutoff")
  expect_error(gistic(scores_laml[, 1:4]), "no column of G-scores")
})

test_that("gistic() reads scores.gistic from its path", {
  path <- tempfile(fileext = ".gistic")
  on.exit(unlink(path))
  writeLines(c(
    paste("Type", "Chromosome", "Start", "End", "-log10(q-value)", "G-score",
      "average amplitude", "frequency",
      sep = "\t"
    ),
    paste("Amp", " 1", "3218610", "14313480", "0.191270", "0.021761",
      "0.754291", "0.026178",
      sep = "\t"
    ),
    paste("Del", " 5", "138609609", "138619622", "6.887040", "0.109965",
      "0.9", "0.2",
      sep = "\t"
    )
  ), path)
  w <- gistic(path, assembly = "hg19")
  expect_identical(w$x$data$columns$value, c(0.021761, -0.109965))
  expect_identical(w$x$data$columns$chrom, c("1", "5"))
})

test_that("gistic() labels each peak on its highest region", {
  peaks <- data.frame(
    type = c("Amp", "Del", "Del"), chrom = c("chr11", "5", "9"),
    start = c(118341650, 112352080, 1), end = c(118354357, 156195999, 141213431),
    label = c("11q23.3 KMT2A", "5q31.2", "9q21.32")
  )
  w <- gistic(scores_laml, peaks, assembly = "hg19")
  m <- w$x$data$meta
  # No region of the 9q21.32 peak: no label.
  expect_identical(m$labelText, c("11q23.3 KMT2A", "5q31.2"))
  expect_identical(m$labelChrom, c("11", "5"))
  expect_identical(m$labelPos, c((118345896 + 118349414) / 2, (138609609 + 138619622) / 2))
  expect_identical(m$labelValue, c(0.189224, -0.109965))
  json <- genome_json(gistic(scores_laml, peaks[1, ], assembly = "hg19"))
  expect_match(json, '"labelText":["11q23.3 KMT2A"]', fixed = TRUE)
  expect_error(gistic(scores_laml, peaks[, 1:2]), "type, chrom, start and end")
})

test_that("gistic_peaks() reads the peaks and names their genes", {
  lesions <- tempfile()
  genes <- tempfile()
  dels <- tempfile()
  on.exit(unlink(c(lesions, genes, dels)))
  writeLines(c(
    paste("Unique Name", "Descriptor", "Wide Peak Limits", "Peak Limits",
      "q values",
      sep = "\t"
    ),
    paste("Amplification Peak 1", "1p33    ",
      "chr1:47516423-47533836(probes 23153:23159)          ",
      "chr1:47517592-47533629(probes 23154:23158)", "0.025106",
      sep = "\t"
    ),
    paste("Amplification Peak 4", "21q22.2 ",
      "chr21:39509205-42282190(probes 1469472:1471687)    ",
      "chr21:1-2(probes 1:2)", "7.0827e-07",
      sep = "\t"
    ),
    paste("Deletion Peak  3", "7p12.1  ",
      "chr7:50632522-51004541(probes 692731:693047)    ",
      "chr7:1-2(probes 1:2)", "0.00078337",
      sep = "\t"
    ),
    paste("Amplification Peak 1 - CN values", "1p33    ",
      "chr1:47516423-47533836(probes 23153:23159)", "x", "0.025106",
      sep = "\t"
    )
  ), lesions)
  writeLines(c(
    "cytoband\t21q22.2\t1p33\t",
    "q value\t7.0827e-07\t0.025106\t",
    "residual q value\t7.0827e-07\t0.025106\t",
    "wide peak boundaries\tchr21:39509205-42282190\tchr1:47516423-47533836\t",
    "genes in wide peak\tSNORA51|ENSG00000207147.1\tCYP4Z1\t",
    "\tERG\tCYP4X1\t",
    "\tETS2\t\t"
  ), genes)
  writeLines(c(
    "cytoband\t7p12.1\t",
    "q value\t0.00078337\t",
    "residual q value\t0.00078337\t",
    "wide peak boundaries\tchr7:50632522-51004541\t",
    "genes in wide peak\tSNORA4|ENSG00000201133.1\t",
    "\tGRB10\t"
  ), dels)
  p <- gistic_peaks(lesions, amp_genes = genes, del_genes = dels)
  expect_identical(p$type, c("Amp", "Amp", "Del"))
  expect_identical(p$cytoband, c("1p33", "21q22.2", "7p12.1"))
  expect_identical(p$chrom, c("1", "21", "7"))
  expect_identical(p$start, c(47516423, 39509205, 50632522))
  expect_identical(p$end, c(47533836, 42282190, 51004541))
  expect_identical(p$q_value, c(0.025106, 7.0827e-07, 0.00078337))
  expect_identical(p$genes[[1]], "CYP4Z1,CYP4X1")
  # Two named genes or fewer are in the label; a gene with an Ensembl id
  # does not count.
  expect_identical(p$label, c("1p33 CYP4Z1, CYP4X1", "21q22.2 ERG, ETS2", "7p12.1 GRB10"))
  expect_identical(
    gistic_peaks(lesions, amp_genes = genes, label_genes = 1)$label,
    c("1p33", "21q22.2", "7p12.1")
  )
  expect_identical(gistic_peaks(lesions)$label, c("1p33", "21q22.2", "7p12.1"))
  expect_error(gistic_peaks(data.frame(a = 1)), "columns of an all_lesions file")
})

test_that("genomeOutput() and renderGenome() make a Shiny binding", {
  skip_if_not_installed("shiny")
  out <- genomeOutput("cn")
  expect_match(as.character(out), "genome", fixed = TRUE)
  expect_match(as.character(out), "420px", fixed = TRUE)
  expect_true(is.function(renderGenome(copy_number(seg_2878, assembly = "hg19"))))
})
