# karyotype() and copy_number_heatmap().

# Somatic variants of TCGA-AB-3009, from tcga_laml.maf.gz in maftools
# (TCGA LAML, hg19). PHF6 is on chromosome 23, as the file numbers X.
laml_maf <- data.frame(
  Hugo_Symbol = c("RUNX1", "WT1", "PHF6", "SUZ12", "CTCF", "ANK3"),
  Chromosome = c(21, 11, 23, 17, 16, 10),
  Start_Position = c(
    36252869, 32417909, 133551224, 30293198, 67660469, 61926581
  ),
  Variant_Classification = c(
    "Frame_Shift_Ins", "Frame_Shift_Ins", "Missense_Mutation",
    "Missense_Mutation", "Nonsense_Mutation", "Splice_Site"
  ),
  Protein_Change = c("p.G138fs", "p.-169fs", "p.G287V", "p.G163D", "p.R457*", ""),
  Tumor_Sample_Barcode = "TCGA-AB-3009"
)
# The two segments of TCGA-AB-3009 longer than 5 Mb with a mean past 0.3
# either way, from TCGA.AB.3009.hg19.seg.txt in maftools.
laml_seg <- data.frame(
  Sample = "TCGA-AB-3009", Chromosome = "Y", Start = c(2650438, 9387994),
  End = c(9164332, 59018259), Segment_Mean = c(-0.4398, -0.3877)
)

test_that("karyotype() reads the variants of a MAF", {
  w <- karyotype(laml_maf, assembly = "hg19")
  expect_s3_class(w, "htmlwidget")
  expect_identical(w$x$data$columns$chrom, c("21", "11", "23", "17", "16", "10"))
  expect_identical(w$x$data$columns$start, laml_maf$Start_Position)
  expect_identical(
    w$x$data$columns$label,
    c(
      "RUNX1 p.G138fs", "WT1 p.-169fs", "PHF6 p.G287V", "SUZ12 p.G163D",
      "CTCF p.R457*", "ANK3"
    )
  )
  # The classes of a MAF, with spaces, and a legend title for them.
  expect_identical(w$x$data$meta$groups, c(
    "Frame Shift Ins", "Missense Mutation", "Nonsense Mutation", "Splice Site"
  ))
  expect_identical(w$x$data$columns$group[[1]], "Frame Shift Ins")
  o <- w$x$options
  expect_identical(o$legendTitle, "variant class")
  expect_identical(o$assembly, "hg19")
  expect_identical(o$layout, "side")
  expect_false(o$density)
  expect_identical(o$densityBin, 1e6)
  expect_null(w$x$data$meta$segChrom)
})

test_that("karyotype() puts the segments of one sample beside the chromosomes", {
  w <- karyotype(laml_maf, laml_seg, assembly = "hg19", color_limit = 1)
  m <- w$x$data$meta
  expect_identical(m$segChrom, c("Y", "Y"))
  expect_identical(m$segStart, c(2650438, 9387994))
  expect_identical(m$segEnd, c(9164332, 59018259))
  expect_identical(m$segValue, c(-0.4398, -0.3877))
  expect_identical(w$x$options$colorLimit, 1)
  expect_identical(w$x$options$valueLabel, "log2 copy number ratio")
  # Segments only: the ideograms and the blocks.
  s <- karyotype(segments = laml_seg, assembly = "hg19")
  expect_length(s$x$data$columns, 0L)
  expect_identical(s$x$data$meta$segChrom, c("Y", "Y"))
})

test_that("karyotype() picks one sample", {
  two <- rbind(laml_seg, transform(laml_seg, Sample = "TCGA-AB-2878"))
  expect_error(
    karyotype(segments = two),
    'holds 2 samples; pick one with `sample`, such as "TCGA-AB-3009"'
  )
  w <- karyotype(laml_maf, two, sample = "TCGA-AB-3009", assembly = "hg19")
  expect_length(w$x$data$meta$segChrom, 2L)
  expect_length(w$x$data$columns$chrom, 6L)
  # A cohort of variants draws whole without `sample`.
  cohort <- rbind(laml_maf, transform(laml_maf, Tumor_Sample_Barcode = "S2"))
  expect_length(karyotype(cohort)$x$data$columns$chrom, 12L)
  expect_length(karyotype(cohort, sample = "S2")$x$data$columns$chrom, 6L)
  expect_error(karyotype(cohort, sample = "S3"), 'has no sample "S3"')
  expect_error(
    karyotype(laml_maf[, 1:4], sample = "S2"),
    "`sample` needs a sample column in `variants`"
  )
})

test_that("karyotype() takes its groups, labels and colours as asked", {
  plain <- karyotype(laml_maf, group = FALSE, tick_color = "grey20")
  expect_null(plain$x$data$columns$group)
  expect_null(plain$x$options$legendTitle)
  expect_identical(plain$x$options$tickColor, "#333333")
  by_gene <- karyotype(laml_maf,
    group = "Hugo_Symbol", label = "Protein_Change",
    group_colors = rep("#009E73", 6), legend_title = "gene"
  )
  expect_identical(by_gene$x$data$meta$groups, laml_maf$Hugo_Symbol)
  expect_identical(by_gene$x$data$columns$label, laml_maf$Protein_Change)
  expect_identical(by_gene$x$data$meta$groupColors, rep("#009E73", 6))
  expect_identical(by_gene$x$options$legendTitle, "gene")
  expect_error(
    karyotype(laml_maf, group_colors = "red"),
    "`group_colors` has to give a colour to each of the 4 groups"
  )
  # A table of positions only: no group, no label.
  bare <- karyotype(data.frame(chrom = "chr21", pos = 36252869))
  expect_named(bare$x$data$columns, c("chrom", "start"))
})

test_that("karyotype() sends its layout, strip and chromosomes", {
  w <- karyotype(laml_maf,
    layout = "stacked", density = TRUE, density_bin = 5e5,
    density_color = "black", chromosomes = c(1:22, "X"),
    legend_position = "right"
  )
  o <- w$x$options
  expect_identical(o$layout, "stacked")
  expect_true(o$density)
  expect_identical(o$densityBin, 5e5)
  expect_identical(o$densityColor, "black")
  expect_identical(o$chromosomes, c(as.character(1:22), "X"))
  expect_identical(o$legendPosition, "right")
  expect_error(karyotype(laml_maf, density = "yes"), "`density`")
  expect_error(karyotype(laml_maf, density_bin = 0), "`density_bin`")
  expect_error(karyotype(laml_maf, layout = "round"), "should be one of")
})

test_that("karyotype() takes the bands of another genome", {
  # The first eight bands of chromosome 21 of hg19, from
  # hg19_cytobands.tsv.gz in maftools, as a genome of its own.
  bands <- data.frame(
    `#chrom` = "chr21",
    chromStart = c(0, 2800000, 6800000, 10900000, 13200000, 14300000, 16400000, 24000000),
    chromEnd = c(2800000, 6800000, 10900000, 13200000, 14300000, 16400000, 24000000, 26800000),
    name = c("p13", "p12", "p11.2", "p11.1", "q11.1", "q11.2", "q21.1", "q21.2"),
    gieStain = c("gvar", "stalk", "gvar", "acen", "acen", "gneg", "gpos100", "gneg"),
    check.names = FALSE
  )
  w <- karyotype(data.frame(chrom = "21", pos = 2e7), cytobands = bands)
  m <- w$x$data$meta
  expect_identical(m$bandChrom, rep("chr21", 8))
  expect_identical(m$bandEnd, bands$chromEnd)
  expect_identical(m$bandStain, bands$gieStain)
  expect_identical(m$bandName[[4]], "p11.1")
  expect_warning(
    karyotype(data.frame(chrom = "21", pos = 36252869), cytobands = bands),
    "end past the end of their chromosome"
  )
  expect_error(karyotype(cytobands = 1), "`cytobands` has to be a data frame")
})

test_that("karyotype() reports bad input", {
  expect_error(karyotype(1), "`variants` has to be a data frame")
  expect_error(karyotype(segments = 1), "`segments` has to be a data frame")
  expect_error(karyotype(data.frame(x = 1)), "has no column of chromosomes")
  expect_warning(
    karyotype(data.frame(chrom = c("21", "chrUn"), pos = c(1e6, 2e6))),
    "1 variant\\(s\\) on chromosomes the genome does not have \\(chrUn\\)"
  )
})

# The segments longer than 5 Mb with a mean past 0.5 either way of three
# patients of the TCGA LAML cohort, from LAML_CBS_segments.tsv.gz in
# maftools (hg19).
cohort_seg <- data.frame(
  Sample = rep(c("TCGA-AB-2878", "TCGA-AB-2904", "TCGA-AB-2938"), c(2, 2, 2)),
  Chromosome = c(5, 8, 5, 20, 5, 19),
  Start = c(89908905, 28805908, 105881818, 21201474, 110926110, 11739580),
  End = c(157726274, 42933372, 180360469, 31386157, 162221666, 19946091),
  Seg.CN = c(-0.936, 0.840, -0.833, 0.802, -0.645, 1.087)
)

test_that("copy_number_heatmap() draws a row per sample", {
  w <- copy_number_heatmap(cohort_seg, assembly = "hg19")
  expect_s3_class(w, "htmlwidget")
  o <- w$x$options
  expect_identical(o$kind, "matrix")
  expect_identical(o$yLabel, "3 samples")
  expect_identical(o$legendTitle, "log2 copy number ratio")
  expect_null(o$neutralColor)
  expect_identical(
    w$x$data$meta$groups,
    c("TCGA-AB-2878", "TCGA-AB-2904", "TCGA-AB-2938")
  )
  expect_identical(w$x$data$columns$group, cohort_seg$Sample)
  expect_identical(w$x$data$columns$label, cohort_seg$Sample)
  expect_identical(w$x$data$columns$value, cohort_seg$Seg.CN)
})

test_that("copy_number_heatmap() orders and picks the samples", {
  f <- transform(cohort_seg, Sample = factor(Sample, levels = rev(unique(Sample))))
  expect_identical(
    copy_number_heatmap(f)$x$data$meta$groups,
    c("TCGA-AB-2938", "TCGA-AB-2904", "TCGA-AB-2878")
  )
  w <- copy_number_heatmap(cohort_seg,
    samples = c("TCGA-AB-2938", "TCGA-AB-2878"), y_label = "patients",
    neutral_color = "white", color_limit = 1
  )
  expect_identical(w$x$data$meta$groups, c("TCGA-AB-2938", "TCGA-AB-2878"))
  expect_identical(w$x$data$columns$value, c(-0.936, 0.840, -0.645, 1.087))
  expect_identical(w$x$options$yLabel, "patients")
  expect_identical(w$x$options$neutralColor, "white")
  expect_identical(w$x$options$colorLimit, 1)
  one <- copy_number_heatmap(cohort_seg, samples = "TCGA-AB-2904")
  expect_identical(one$x$options$yLabel, "1 sample")
  expect_error(
    copy_number_heatmap(cohort_seg, samples = "TCGA-AB-3009"),
    'has no sample "TCGA-AB-3009"'
  )
})

test_that("copy_number_heatmap() reports bad input", {
  expect_error(copy_number_heatmap(1), "`segments` has to be a data frame")
  expect_error(
    copy_number_heatmap(cohort_seg[, -1]),
    "has no column of samples; name it with `sample`"
  )
  expect_error(copy_number_heatmap(cohort_seg, samples = NA), "`samples`")
})
